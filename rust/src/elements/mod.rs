//! Element operations for browser automation.
//!
//! This module provides utilities for:
//! - Working with CSS selectors
//! - Checking element visibility
//! - Extracting element content

pub mod content;
pub mod reusable;
pub mod selectors;
pub mod visibility;
pub use reusable::{check, find_first, has_text, is_checked};

pub use content::{
    ElementLogInfo, get_attribute, input_value, is_element_empty, text_content,
    truncate_for_preview,
};
pub use selectors::{
    ParsedSelector, build_text_selector, escape_selector_value, extract_text_from_selector,
    has_nth_of_type, is_text_selector, normalize_selector, parse_nth_of_type,
};
pub use visibility::{count, is_enabled, is_in_viewport, is_visible, needs_scrolling};
