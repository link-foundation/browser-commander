//! Reproduces command-stream#252 using the trace harness's locked dependencies.

use command_stream::StreamingRunner;

fn main() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let runner =
                || StreamingRunner::from_argv("/this-command-does-not-exist", [] as [&str; 0]);
            let mut stream = runner().stream();
            println!(
                "stream pid={:?}, next={:?}",
                stream.wait_for_pid().await,
                stream.next().await
            );
            let (_, _, code) = runner().stream().collect().await;
            println!("stream collect exit={code}");
            println!(
                "runner collect error={}",
                runner().collect().await.unwrap_err()
            );
        });
}
