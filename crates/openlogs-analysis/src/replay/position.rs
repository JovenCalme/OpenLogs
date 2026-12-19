use crate::replay::Track;

/// Over this gap between samples a unit's position is not backed by the log.
const STALE_MS: i32 = 2_000;
/// The same replay floor label can span two rooms on opposite sides of the world.
const MAX_INTERPOLATION_DISTANCE: f32 = 100.0;

/// Where the unit of `track` was at `t`, interpolated linearly; `None` before its first sample,
/// inside a sample gap over [`STALE_MS`] and once more than [`STALE_MS`] past its last sample.
pub(crate) fn position_at(track: &Track, t: i32) -> Option<(f32, f32)> {
    position_with_floor_at(track, t).map(|(position, _)| position)
}

/// An evidence-backed position and the known floor of its latest sample at or before `t`.
pub(crate) fn position_with_floor_at(track: &Track, t: i32) -> Option<((f32, f32), Option<u32>)> {
    let (i, j, f) = sample_at(track, t)?;
    let position = (
        track.x[i] + (track.x[j] - track.x[i]) * f,
        track.y[i] + (track.y[j] - track.y[i]) * f,
    );
    let floor = track.map[i];
    Some((position, (floor != 0).then_some(floor)))
}

/// Direction in log coordinates, with 0 facing north and positive angles toward west.
pub(crate) fn facing_at(track: &Track, t: i32) -> Option<f32> {
    let (i, j, f) = sample_at(track, t)?;
    let start = *track.facing.get(i)?;
    let end = *track.facing.get(j)?;
    let delta = end - start;
    (start.is_finite() && end.is_finite()).then(|| start + delta.sin().atan2(delta.cos()) * f)
}

fn sample_at(track: &Track, t: i32) -> Option<(usize, usize, f32)> {
    let after = track.t.partition_point(|&sample| sample <= t);
    let i = after.checked_sub(1)?;
    // A sample at `t` is exact even when a long gap follows it.
    if track.t[i] == t {
        return Some((i, i, 0.0));
    }
    let Some(&next_t) = track.t.get(after) else {
        return (t - track.t[i] <= STALE_MS).then_some((i, i, 0.0));
    };
    let gap = next_t - track.t[i];
    if gap > STALE_MS
        || (track.map[i] != 0 && track.map[after] != 0 && track.map[i] != track.map[after])
        || (track.x[after] - track.x[i]).hypot(track.y[after] - track.y[i])
            > MAX_INTERPOLATION_DISTANCE
    {
        return None;
    }
    let f = (t - track.t[i]) as f32 / gap as f32;
    Some((i, after, f))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(samples: &[(i32, f32)]) -> Track {
        Track {
            actor: 1,
            t: samples.iter().map(|s| s.0).collect(),
            x: samples.iter().map(|s| s.1).collect(),
            y: vec![0.0; samples.len()],
            facing: vec![0.0; samples.len()],
            map: vec![0; samples.len()],
        }
    }

    #[test]
    fn interpolates_between_close_samples_only() {
        let track = track(&[(1_000, 0.0), (2_000, 10.0), (5_000, 40.0)]);
        assert_eq!(position_at(&track, 999), None);
        assert_eq!(position_at(&track, 1_500), Some((5.0, 0.0)));
        assert_eq!(position_at(&track, 3_000), None, "inside a 3 s gap");
        assert_eq!(position_at(&track, 2_000), Some((10.0, 0.0)));
        assert_eq!(position_at(&track, 7_000), Some((40.0, 0.0)));
        assert_eq!(position_at(&track, 7_001), None);
    }

    #[test]
    fn does_not_interpolate_spell_anchors_through_same_floor_teleports() {
        let mut track = track(&[(1_000, 0.0), (2_000, 1_000.0)]);
        track.map.fill(567);
        assert_eq!(position_at(&track, 1_500), None);
        assert_eq!(facing_at(&track, 1_500), None);
        assert_eq!(position_at(&track, 2_000), Some((1_000.0, 0.0)));
    }
}
