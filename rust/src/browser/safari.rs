//! Installed Safari and Technology Preview through classic W3C WebDriver.

#[cfg(feature = "webdriver")]
use super::{
    browser_process::BrowserCloser,
    launcher::Browser,
    webdriver::{ManagedWebDriver, WebDriverBrowser, WebDriverOptions, launch_webdriver},
};
use super::{
    find_browser_source,
    real_browser::{RealBrowserLaunchResult, RealBrowserOptions},
};
use crate::core::engine::EngineError;
#[cfg(feature = "webdriver")]
use crate::core::engine::{EngineAdapter, EngineType};
use anyhow::Result;
#[cfg(feature = "webdriver")]
use std::{path::PathBuf, sync::Arc, time::Duration};

pub fn is_safari_channel(channel: &str) -> bool {
    find_browser_source(channel).is_some_and(|source| source.family == "safari")
}

pub fn unsupported(feature: &str) -> EngineError {
    EngineError::Unsupported {
        browser: "safari".into(),
        feature: feature.into(),
    }
}

#[derive(Debug, thiserror::Error)]
#[error(
    "Safari automation setup required: {cause}. In Safari → Settings → Advanced enable 'Show features for web developers', then Develop → 'Allow Remote Automation'. Run \"{driver}\" --enable once (an admin password may be required). Call open_safari_settings() to open Advanced settings."
)]
pub struct SafariSetupError {
    #[source]
    pub cause: anyhow::Error,
    pub driver: String,
}

#[cfg(feature = "webdriver")]
pub(crate) fn launch_error(error: anyhow::Error, browser: WebDriverBrowser) -> anyhow::Error {
    let message = error.to_string().to_lowercase();
    if message.contains("allow remote automation")
        || message.contains("--enable")
        || message.contains("not authorized")
        || message.contains("remote automation is disabled")
    {
        SafariSetupError {
            cause: error,
            driver: driver_path(browser).into(),
        }
        .into()
    } else {
        error
    }
}

/// safaridriver serves one Safari automation session at a time. Launched right
/// after a previous session closed, CI saw a new driver exit with code 1 before
/// it was ready, and a ready driver refuse the new-session request (issue
/// #128). Both are start-up failures of a driver this process owns, so a Safari
/// launch starts a fresh driver for them, a bounded number of times.
#[cfg(feature = "webdriver")]
const LAUNCH_ATTEMPTS: u32 = 3;
#[cfg(feature = "webdriver")]
const RETRY_DELAY: Duration = Duration::from_secs(1);

/// Whether a failed launch is a driver start-up failure worth a fresh driver.
#[cfg(feature = "webdriver")]
pub(crate) fn is_transient_start_error(error: &anyhow::Error) -> bool {
    if error.downcast_ref::<SafariSetupError>().is_some() {
        return false;
    }
    let refused = error.chain().any(|cause| {
        cause.downcast_ref::<std::io::Error>().is_some_and(|io| {
            matches!(
                io.kind(),
                std::io::ErrorKind::ConnectionRefused | std::io::ErrorKind::ConnectionReset
            )
        })
    });
    let message = format!("{error:#}").to_lowercase();
    refused
        || message.contains("webdriver exited with")
        || message.contains("connection refused")
        || message.contains("connection reset")
}

#[cfg(feature = "webdriver")]
async fn launch_webdriver_with_retry(options: WebDriverOptions) -> Result<ManagedWebDriver> {
    let mut attempt = 1;
    loop {
        match launch_webdriver(options.clone()).await {
            Ok(driver) => return Ok(driver),
            Err(error) if attempt < LAUNCH_ATTEMPTS && is_transient_start_error(&error) => {
                if crate::core::logger::is_verbose_enabled() {
                    eprintln!(
                        "[webdriver] Safari launch attempt {attempt} failed, retrying in {}ms: {error:#}",
                        RETRY_DELAY.as_millis()
                    );
                }
                attempt += 1;
                tokio::time::sleep(RETRY_DELAY).await;
            }
            Err(error) => return Err(error),
        }
    }
}

#[cfg(feature = "webdriver")]
fn driver_path(browser: WebDriverBrowser) -> &'static str {
    if browser == WebDriverBrowser::SafariTechnologyPreview {
        "/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver"
    } else {
        "/usr/bin/safaridriver"
    }
}

/// Open Advanced settings on explicit request. Authorization stays manual.
pub async fn open_safari_settings(technology_preview: bool) -> Result<()> {
    if !cfg!(target_os = "macos") {
        return Err(unsupported("Safari settings outside macOS").into());
    }
    let app = if technology_preview {
        "Safari Technology Preview"
    } else {
        "Safari"
    };
    crate::utilities::run_command("osascript", &[
        "-e".into(), format!("tell application \"{app}\" to activate"),
        "-e".into(), format!("tell application \"{app}\" to open location \"x-safari-preferences:com.apple.Safari.preferences.Advanced\"")
    ], Default::default()).await?;
    Ok(())
}

#[cfg(feature = "webdriver")]
#[async_trait::async_trait]
impl BrowserCloser for ManagedWebDriver {
    async fn close(&self) -> Result<()> {
        ManagedWebDriver::close(self).await
    }
}

/// Launch Safari without creating a disk profile. Cookies are opt-in.
#[cfg(feature = "webdriver")]
pub async fn launch_safari_real(options: RealBrowserOptions) -> Result<RealBrowserLaunchResult> {
    launch_safari_real_with_webdriver(options, WebDriverOptions::default()).await
}

#[cfg(not(feature = "webdriver"))]
pub async fn launch_safari_real(_options: RealBrowserOptions) -> Result<RealBrowserLaunchResult> {
    Err(super::webdriver::disabled())
}

#[cfg(feature = "webdriver")]
pub(crate) async fn launch_safari_real_with_webdriver(
    options: RealBrowserOptions,
    webdriver_options: WebDriverOptions,
) -> Result<RealBrowserLaunchResult> {
    for (feature, requested) in [
        ("launch restrictions", !options.restrictions.is_empty()),
        (
            "profile migration (use imported seed cookies)",
            options.migrate_from.is_some(),
        ),
        ("CDP port", options.remote_debugging_port.is_some()),
    ] {
        if requested {
            return Err(unsupported(feature).into());
        }
    }
    let source = find_browser_source(options.browser_channel())
        .ok_or_else(|| anyhow::anyhow!("Unknown Safari channel"))?;
    let browser = if source.id == "safari-technology-preview" {
        WebDriverBrowser::SafariTechnologyPreview
    } else {
        WebDriverBrowser::Safari
    };
    let executable = options
        .executable_path
        .clone()
        .or_else(|| webdriver_options.driver_executable.clone())
        .unwrap_or_else(|| PathBuf::from(driver_path(browser)));
    let native = Arc::new(
        launch_webdriver_with_retry(WebDriverOptions {
            browser,
            driver_executable: options
                .executable_path
                .or(webdriver_options.driver_executable.clone()),
            user_data_dir: options.user_data_dir,
            headless: options.headless,
            args: [
                options.args,
                options.extra_args,
                webdriver_options.args.clone(),
            ]
            .concat(),
            preferences: options.preferences,
            local_state: options.local_state,
            default_browser_check: options.default_browser_check,
            first_run: options.first_run,
            env: options.env,
            downloads: options.downloads,
            launch_timeout: options.startup_timeout,
            bidi: false,
            keep_session_cookies: options
                .keep_session_cookies
                .or(webdriver_options.keep_session_cookies),
            restore_tabs: options.restore_tabs || webdriver_options.restore_tabs,
            ..webdriver_options
        })
        .await?,
    );
    let seed = async {
        let mut state = options
            .storage_state
            .map(|input| input.load())
            .transpose()?
            .unwrap_or(super::storage_state::StorageState {
                cookies: Vec::new(),
                origins: Vec::new(),
            });
        state.cookies.extend(options.seed_cookies);
        if !state.cookies.is_empty() || !state.origins.is_empty() {
            native.restore_state(state).await?;
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    if let Err(error) = seed {
        native.close().await?;
        return Err(error);
    }
    let process = native.process_handle();
    let page: Arc<dyn EngineAdapter> = native.clone();
    Ok(RealBrowserLaunchResult {
        browser: Browser {
            engine: EngineType::Fantoccini,
            user_data_dir: PathBuf::new(),
            headless: false,
        },
        page,
        cdp_endpoint: String::new(),
        remote_debugging_port: 0,
        executable_path: executable,
        user_data_dir: PathBuf::new(),
        temporary_profile: false,
        keep_session_cookies: false,
        warnings: native.warnings().to_vec(),
        args: Vec::new(),
        default_restrictions: Vec::new(),
        browser_process: process,
        downloads: None,
        migration: None,
        closer: native.clone(),
        webdriver: Some(native),
    })
}

#[cfg(all(test, feature = "webdriver"))]
mod tests {
    use super::*;

    #[test]
    fn driver_start_failures_are_transient() {
        for error in [
            anyhow::anyhow!("WebDriver exited with 1: "),
            anyhow::Error::new(std::io::Error::from(std::io::ErrorKind::ConnectionRefused))
                .context("webdriver did not respond"),
            anyhow::anyhow!("tcp connect error: Connection refused (os error 61)"),
        ] {
            assert!(is_transient_start_error(&error), "{error:#}");
        }
    }

    #[test]
    fn setup_and_other_failures_are_not_retried() {
        let setup = launch_error(
            anyhow::anyhow!("You must enable the 'Allow Remote Automation' option"),
            WebDriverBrowser::Safari,
        );
        assert!(!is_transient_start_error(&setup));
        assert!(!is_transient_start_error(&anyhow::anyhow!(
            "WebDriver launch timed out"
        )));
    }
}
