mod background;
mod border;
mod canvas;
mod entity;
mod paint;
mod utils;

pub use crate::paint::entity::DisplayCommand;
pub use crate::paint::paint::{build_display_list, paint};
