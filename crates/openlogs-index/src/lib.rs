//! Single-pass index of a combat log: fights, outcomes, rosters and byte ranges.

mod builder;
mod cache;
mod combat;
mod forever_dungeons;
mod markers;
mod model;
mod raid_buffs;
mod runs;
mod scan;

pub use builder::{IndexBuilder, LineSpan};
pub use cache::{CacheKey, CacheStatus, load_or_build};
pub use forever_dungeons::BlackrockSpireWing;
pub use markers::MarkerState;
pub use model::*;
pub use scan::{Indexer, index_bytes, index_file, map_log};
