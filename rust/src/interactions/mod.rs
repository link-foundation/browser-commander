//! Interaction operations for browser automation.
//!
//! This module provides utilities for:
//! - Clicking elements
//! - Scrolling elements into view
//! - Filling form elements
//! - Page-level keyboard input

pub mod click;
pub mod click_activation;
pub mod click_result;
pub mod fill;
pub mod keyboard;
pub mod overlays;
pub mod scroll;

pub use click::{ClickOptions, capture_pre_click_state, click_button, click_element, verify_click};
pub use click_activation::{
    ActivationOptions, ClickActionability, ClickActivation, ClickDispatchError, ClickPoint,
    ClickScroll, DispatchDetail, NO_AUTO_SCROLL_DEPRECATION, ScrollPosition, dispatch_click,
    measure_click_point, read_scroll_position, restore_scroll_position,
};
pub use click_result::{ClickEffect, ClickResult, ClickStatus, Evidence, next_action_id};
pub use fill::{FillOptions, FillResult, fill_text_area, perform_fill, verify_fill};
pub use keyboard::{key_down, key_up, press_key, type_text};
pub use overlays::dismiss_overlays;
pub use scroll::{
    ScrollBehavior, ScrollOptions, ScrollResult, scroll_into_view, scroll_into_view_if_needed,
    verify_scroll,
};
