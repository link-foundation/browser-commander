//! Reproduces command-stream#253 on Unix. Use this file as a Cargo binary with
//! `command-stream = { version = "=2.0.0", default-features = false }` and
//! `tokio = { version = "=1.54.1", features = ["rt", "time"] }`.
//! Pass a new file path in a temporary directory as the first argument.

use command_stream::StreamingRunner;
use std::{fs, path::PathBuf, thread, time::Duration};

fn main() {
    let marker = PathBuf::from(std::env::args_os().nth(1).expect("new marker path"));
    assert!(!marker.exists());
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let (stream, first_output) = runtime.block_on(async {
        let mut stream = StreamingRunner::from_argv(
            "sh",
            [
                "-c",
                "(sleep 0.6; printf alive > \"$1\") & printf ready; wait",
                "sh",
                marker.to_str().unwrap(),
            ],
        )
        .stream();
        let first = tokio::time::timeout(Duration::from_secs(2), stream.next())
            .await
            .unwrap();
        (stream, first)
    });
    println!("first output: {first_output:?}");
    drop(runtime);
    drop(stream);
    for _ in 0..20 {
        if marker.exists() {
            break;
        }
        thread::sleep(Duration::from_millis(100));
    }
    let result = fs::read_to_string(&marker);
    println!("descendant after runtime drop: {result:?}");
    if result.is_ok() {
        fs::remove_file(marker).unwrap();
    }
}
