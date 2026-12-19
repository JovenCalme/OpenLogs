use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::State;

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Default)]
pub struct WclState(Arc<Mutex<Connection>>);

#[derive(Default)]
struct Connection {
    active: Option<Arc<Client>>,
    revision: u64,
}

struct Client {
    agent: ureq::Agent,
    credentials: String,
    tokens: Mutex<HashMap<Site, (String, Instant)>>,
}

#[derive(Clone, Copy, Deserialize, Serialize, Eq, Hash, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Site {
    Global,
    Classic,
    Forever,
    Fresh,
    Vanilla,
    Sod,
}

impl Site {
    fn host(self) -> &'static str {
        match self {
            Self::Global => "www.warcraftlogs.com",
            Self::Classic => "classic.warcraftlogs.com",
            Self::Forever => "forever.warcraftlogs.com",
            Self::Fresh => "fresh.warcraftlogs.com",
            Self::Vanilla => "vanilla.warcraftlogs.com",
            Self::Sod => "sod.warcraftlogs.com",
        }
    }
}

#[derive(Deserialize)]
struct Token {
    access_token: String,
    expires_in: u64,
}

impl Client {
    fn new(id: &str, secret: &str) -> Result<Self> {
        if id.is_empty()
            || secret.is_empty()
            || id.len() > 256
            || secret.len() > 1024
            || id.contains(':')
            || id.chars().chain(secret.chars()).any(char::is_control)
        {
            return Err("auth");
        }
        let config = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(40)))
            .max_redirects(0)
            .build();
        Ok(Self {
            agent: config.into(),
            credentials: format!("Basic {}", STANDARD.encode(format!("{id}:{secret}"))),
            tokens: Mutex::new(HashMap::new()),
        })
    }

    fn token(&self, site: Site, rejected: Option<&str>) -> Result<String> {
        let mut tokens = self.tokens.lock().map_err(|_| "internal")?;
        if let Some((value, expiry)) = tokens.get(&site)
            && Instant::now() < *expiry
            && rejected != Some(value.as_str())
        {
            return Ok(value.clone());
        }
        let mut response = self
            .agent
            .post(format!("https://{}/oauth/token", site.host()))
            .header("Authorization", &self.credentials)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .send("grant_type=client_credentials")
            .map_err(http_error)?;
        if !response.status().is_success() {
            return Err("network");
        }
        let token: Token = decode(response.body_mut(), 128 * 1024)?;
        if token.access_token.is_empty() || token.expires_in == 0 {
            return Err("auth");
        }
        let expiry = Instant::now()
            .checked_add(Duration::from_secs(token.expires_in.saturating_sub(30)))
            .ok_or("auth")?;
        tokens.insert(site, (token.access_token.clone(), expiry));
        Ok(token.access_token)
    }

    fn query(&self, site: Site, query: &str, variables: Value) -> Result<Value> {
        let uri = format!("https://{}/api/v2/client", site.host());
        let payload = json!({ "query": query, "variables": variables }).to_string();
        let send = |token: &str| {
            self.agent
                .post(&uri)
                .header("Authorization", format!("Bearer {token}"))
                .header("Content-Type", "application/json")
                .send(payload.as_str())
        };
        let key = self.token(site, None)?;
        let mut response = match send(&key) {
            Err(ureq::Error::StatusCode(401)) => {
                let fresh = self.token(site, Some(&key))?;
                send(&fresh).map_err(http_error)?
            }
            other => other.map_err(http_error)?,
        };
        if !response.status().is_success() {
            return Err("network");
        }
        let response: Value = decode(response.body_mut(), 16 * 1024 * 1024)?;
        if response
            .get("errors")
            .is_some_and(|errors| errors.as_array().is_none_or(|list| !list.is_empty()))
        {
            return Err("api");
        }
        response.get("data").cloned().ok_or("format")
    }
}

fn decode<T: serde::de::DeserializeOwned>(body: &mut ureq::Body, limit: u64) -> Result<T> {
    let bytes = body
        .with_config()
        .limit(limit)
        .read_to_vec()
        .map_err(|_| "format")?;
    serde_json::from_slice(&bytes).map_err(|_| "format")
}

fn http_error(error: ureq::Error) -> &'static str {
    match error {
        ureq::Error::StatusCode(400 | 401) => "auth",
        ureq::Error::StatusCode(403 | 404) => "report",
        ureq::Error::StatusCode(429) => "limit",
        _ => "network",
    }
}

fn report_code(code: &str) -> Result<()> {
    if code.len() == 16 && code.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        Ok(())
    } else {
        Err("code")
    }
}

fn report(data: Value) -> Result<Value> {
    data.pointer("/reportData/report")
        .filter(|value| value.is_object())
        .cloned()
        .ok_or("report")
}

impl WclState {
    fn client(&self) -> Result<Arc<Client>> {
        self.0
            .lock()
            .map_err(|_| "internal")?
            .active
            .clone()
            .ok_or("credentials")
    }
}

#[tauri::command]
pub fn wcl_configured(state: State<'_, WclState>) -> bool {
    state.client().is_ok()
}

#[tauri::command]
pub async fn wcl_configure(
    state: State<'_, WclState>,
    site: Site,
    id: String,
    secret: String,
) -> Result<()> {
    let client = Client::new(id.trim(), secret.trim())?;
    let state = state.inner().clone();
    let revision = {
        let mut connection = state.0.lock().map_err(|_| "internal")?;
        connection.revision += 1;
        connection.revision
    };
    tauri::async_runtime::spawn_blocking(move || {
        client.query(site, "query { rateLimitData { limitPerHour } }", json!({}))?;
        let mut connection = state.0.lock().map_err(|_| "internal")?;
        if connection.revision != revision {
            return Err("cancelled");
        }
        connection.active = Some(Arc::new(client));
        Ok(())
    })
    .await
    .map_err(|_| "internal")?
}

#[tauri::command]
pub fn wcl_disconnect(state: State<'_, WclState>) -> Result<()> {
    let mut connection = state.0.lock().map_err(|_| "internal")?;
    connection.revision += 1;
    connection.active = None;
    Ok(())
}

const REPORT_QUERY: &str = r#"
query ReportIndex($code: String!) {
  reportData {
    report(code: $code) {
      code title startTime endTime revision
      zone { name }
      fights { id encounterID name difficulty kill startTime endTime }
      masterData { actors { id name } abilities { gameID name } }
    }
  }
}
"#;

#[tauri::command]
pub async fn wcl_report(state: State<'_, WclState>, site: Site, code: String) -> Result<Value> {
    report_code(&code)?;
    let client = state.client()?;
    tauri::async_runtime::spawn_blocking(move || {
        report(client.query(site, REPORT_QUERY, json!({ "code": code }))?)
    })
    .await
    .map_err(|_| "internal")?
}

const EVENTS_QUERY: &str = r#"
query FightPage($code: String!, $fight: Int!, $start: Float!, $end: Float!) {
  reportData {
    report(code: $code) {
      revision
      events(fightIDs: [$fight], startTime: $start, endTime: $end, dataType: All, limit: 500) {
        data nextPageTimestamp
      }
    }
  }
}
"#;

#[tauri::command]
pub async fn wcl_events(
    state: State<'_, WclState>,
    site: Site,
    code: String,
    fight: u32,
    start: f64,
    end: f64,
    revision: Option<u64>,
) -> Result<Value> {
    report_code(&code)?;
    if fight == 0 || !start.is_finite() || !end.is_finite() || start < 0.0 || end <= start {
        return Err("range");
    }
    let client = state.client()?;
    tauri::async_runtime::spawn_blocking(move || {
        let response = report(client.query(
            site,
            EVENTS_QUERY,
            json!({ "code": code, "fight": fight, "start": start, "end": end }),
        )?)?;
        if revision.is_some() && response["revision"].as_u64() != revision {
            return Err("revision");
        }
        let page = response
            .get("events")
            .filter(|value| value["data"].is_array())
            .ok_or("format")?;
        if let Some(next) = page["nextPageTimestamp"].as_f64()
            && (next <= start || next > end)
        {
            return Err("cursor");
        }
        Ok(page.clone())
    })
    .await
    .map_err(|_| "internal")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_tokens_separate_for_different_sites() {
        let client = Client::new("test-id", "test-secret").unwrap();
        let expiry = Instant::now() + Duration::from_secs(60);
        *client.tokens.lock().unwrap() = HashMap::from([
            (Site::Global, ("retail".to_owned(), expiry)),
            (Site::Classic, ("classic".to_owned(), expiry)),
        ]);
        assert_eq!(client.token(Site::Classic, None), Ok("classic".to_owned()));
        assert_eq!(client.token(Site::Global, None), Ok("retail".to_owned()));
    }
}
