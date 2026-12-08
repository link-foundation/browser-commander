//! Managed browser sessions, capabilities and WebDriver BiDi.

pub mod bidi;
mod capabilities;
#[cfg(feature = "webdriver")]
mod managed;
#[cfg(feature = "webdriver")]
mod snapshot;

pub use capabilities::build_capabilities;
#[cfg(feature = "webdriver")]
pub use fantoccini::{Client as WebDriverClient, Locator};
#[cfg(feature = "webdriver")]
pub(crate) use managed::launch_webdriver_in_profile;
#[cfg(feature = "webdriver")]
pub use managed::{ManagedWebDriver, launch_webdriver};
#[cfg(feature = "webdriver")]
pub use snapshot::{WebDriverSnapshotResult, launch_webdriver_snapshot};

use crate::downloads::DownloadSetting;
use serde_json::{Value, json};
use std::{collections::HashMap, path::PathBuf, time::Duration};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum WebDriverBrowser {
    #[default]
    Chrome,
    Firefox,
    Safari,
    SafariTechnologyPreview,
}

impl WebDriverBrowser {
    pub fn is_safari(self) -> bool {
        matches!(self, Self::Safari | Self::SafariTechnologyPreview)
    }
}

#[derive(Clone, Debug)]
pub struct WebDriverOptions {
    pub browser: WebDriverBrowser,
    /// Matching chromedriver/geckodriver; otherwise the chromedriver
    /// downloaded with a Chrome for Testing `browser_executable` (issue
    /// #179), else resolved through PATH.
    pub driver_executable: Option<PathBuf>,
    pub browser_executable: Option<PathBuf>,
    /// An existing dedicated profile is retained on close. Never use a profile
    /// that is already open in another browser.
    pub user_data_dir: Option<PathBuf>,
    pub headless: bool,
    pub sandbox: bool,
    pub args: Vec<String>,
    pub preferences: Value,
    pub local_state: Value,
    pub default_browser_check: Option<bool>,
    pub first_run: bool,
    pub automation_parity: bool,
    pub capabilities: serde_json::Map<String, Value>,
    /// Added to the driver and inherited by its browser; parent stays unchanged.
    pub env: Option<HashMap<String, String>>,
    pub downloads: DownloadSetting,
    pub launch_timeout: Duration,
    /// Request webSocketUrl and connect when the driver supplies it.
    pub bidi: bool,
    /// Chrome restrictions added before `args` (issue #179). `None` picks
    /// them from `browser_executable`: the `chrome-for-testing` preset for
    /// Chrome for Testing, nothing otherwise. `Some(vec![])` opts out.
    pub default_restrictions: Option<Vec<String>>,
    /// Keep session cookies across restarts: `None` keeps them with
    /// `user_data_dir` and leaves a temporary profile untouched (issue #187).
    /// Chrome gets `--restore-last-session`, Firefox restores its previous
    /// session, and Safari reports a warning.
    pub keep_session_cookies: Option<bool>,
    /// With session cookies kept, also reopen the last session's tabs.
    pub restore_tabs: bool,
}

impl Default for WebDriverOptions {
    fn default() -> Self {
        Self {
            browser: WebDriverBrowser::Chrome,
            driver_executable: None,
            browser_executable: None,
            user_data_dir: None,
            headless: false,
            sandbox: true,
            args: Vec::new(),
            preferences: json!({}),
            local_state: json!({}),
            default_browser_check: None,
            first_run: false,
            automation_parity: true,
            capabilities: Default::default(),
            env: None,
            downloads: DownloadSetting::Off,
            launch_timeout: Duration::from_secs(30),
            bidi: true,
            default_restrictions: None,
            keep_session_cookies: None,
            restore_tabs: false,
        }
    }
}

#[cfg(not(feature = "webdriver"))]
pub(crate) fn disabled() -> anyhow::Error {
    anyhow::anyhow!(
        "WebDriver browser automation requires the browser-commander `webdriver` feature"
    )
}
