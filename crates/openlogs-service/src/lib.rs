//! Turns fights into the JSON shapes the UI shows (mirrored by `ui/src/api/types.ts`).

pub mod auras_dto;
pub mod casts_dto;
pub mod compare_dto;
pub mod detail_dto;
pub mod interrupts_dto;
pub mod log_dto;
pub mod meter_dto;
pub mod overview_dto;
pub mod overview_player_dto;
pub mod player_dto;
pub mod preparation_dto;
mod raid_buff_evidence;
pub mod raid_bursts_dto;
pub mod raid_overview_dto;
pub mod recap_dto;
mod refs;
pub mod replay_dto;
pub mod report_dto;
mod reports;
pub mod resources_dto;
pub mod scope_dto;
mod set_merge;
#[cfg(test)]
mod test_fight;
pub mod views_dto;

pub use raid_buff_evidence::raid_buff_evidence;
pub use raid_bursts_dto::raid_bursts;
pub use reports::*;
pub use set_merge::*;
