//! Harness crate: the real sources, with stand-ins for the rest of the crate.
#![allow(dead_code)]

#[path = "../../../rust/src/playwright/mod.rs"]
pub mod playwright;

#[path = "../../../rust/src/puppeteer/mod.rs"]
pub mod puppeteer;

#[path = "../../../rust/src/capture.rs"]
pub mod capture;
#[path = "../../../rust/src/capture_encoding.rs"]
mod capture_encoding;
#[path = "../../../rust/src/browser/migration/domains.rs"]
pub(crate) mod domains;
#[path = "../../../rust/src/utilities/subprocess.rs"]
pub mod subprocess;
#[path = "../../../rust/src/traces/mod.rs"]
pub mod traces;

pub mod core {
    #[path = "../../../../rust/src/core/engine.rs"]
    pub mod engine;
    pub use engine::{EngineAdapter, EngineError};
    #[cfg(test)]
    #[path = "../../../../rust/src/core/stub_engine.rs"]
    pub(crate) mod stub_engine;
}

pub mod interactions {
    #[path = "../../../../rust/src/interactions/click_result.rs"]
    pub mod click_result;
}

pub mod utilities {
    pub use super::subprocess;
}

pub mod browser {
    #[path = "../../../../rust/src/browser/playwright_driver_page.rs"]
    pub mod playwright_driver_page;
    #[path = "../../../../rust/src/browser/session_cookies.rs"]
    mod session_cookies;
    mod migration {
        pub(crate) use crate::domains;
    }
}

pub mod parity {
    pub(crate) const VERSION_EXPRESSION: &str = r#"(() => {
  const text = id => (document.getElementById(id)?.textContent ?? '').trim();
  if (!text('command_line') || !text('executable_path')) return null;
  return { commandLine:text('command_line'), version:text('version'), executablePath:text('executable_path') };
})()"#;
}
