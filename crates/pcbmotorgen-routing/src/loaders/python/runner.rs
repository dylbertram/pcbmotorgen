use std::io::{Read, Write};
use std::process::{Command, Output, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

use crate::context::RoutingContext;
use crate::error::{RoutingError, RoutingErrorKind};
use crate::model::RoutingResult;

/// Longest a script may take to generate one winding.
const GENERATE_TIMEOUT: Duration = Duration::from_secs(60);

/// Run `python3 script args` with `input` on stdin, and stop it at `timeout`.
/// Input and output move on their own threads, so neither can block the other.
pub(super) fn run_script(
    script: &std::path::Path,
    args: &[&str],
    input: &[u8],
    timeout: Duration,
) -> Result<Output, String> {
    let name = script.display();
    let deadline = Instant::now() + timeout;
    let mut child = Command::new("python3")
        .arg(script)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to start python3 runner {name}: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let input = input.to_vec();
        // A script may ignore its input; its exit status and output decide.
        std::thread::spawn(move || drop(stdin.write_all(&input)));
    }
    let stdout = child.stdout.take().map(read_all);
    let stderr = child.stderr.take().map(read_all);

    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(5)),
            Ok(None) => break None,
            Err(e) => {
                let _ = child.kill();
                return Err(format!("python runner {name} failed: {e}"));
            }
        }
    };
    let collect = |pipe: Option<Receiver<Vec<u8>>>| {
        let left = deadline.saturating_duration_since(Instant::now()) + Duration::from_millis(500);
        pipe.and_then(|pipe| pipe.recv_timeout(left).ok())
    };
    if let (Some(status), Some(stdout), Some(stderr)) = (status, collect(stdout), collect(stderr)) {
        return Ok(Output { status, stdout, stderr });
    }
    let _ = child.kill();
    let _ = child.wait();
    Err(format!("python runner {name} did not finish within {} s and was stopped", timeout.as_secs_f64()))
}

fn read_all(mut pipe: impl Read + Send + 'static) -> Receiver<Vec<u8>> {
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        let _ = tx.send(bytes);
    });
    rx
}

/// Run a Python runner at `script_path` with `ctx`, returning the parsed
/// (unvalidated) [`RoutingResult`]. Callers pass the result through
/// [`Validator::validate`](crate::validator::Validator::validate).
pub(crate) fn run_python_runner(
    script_path: &std::path::Path,
    ctx: &RoutingContext,
) -> Result<RoutingResult, RoutingError> {
    let input = serde_json::to_string(ctx).map_err(|e| {
        RoutingError::new(
            0,
            "context",
            RoutingErrorKind::Generation,
            format!("failed to serialise routing context for python runner: {e}"),
        )
    })?;

    let output = run_script(script_path, &[], input.as_bytes(), GENERATE_TIMEOUT)
        .map_err(|e| RoutingError::new(0, "loader", RoutingErrorKind::Generation, e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(RoutingError::new(
            0,
            "loader",
            RoutingErrorKind::Generation,
            format!(
                "python runner {} exited with {}: {}",
                script_path.display(),
                output.status,
                stderr.trim()
            ),
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str::<RoutingResult>(stdout.trim()).map_err(|e| {
        RoutingError::new(
            0,
            "runner_output",
            RoutingErrorKind::Malformed,
            format!(
                "python runner output is not a valid RoutingResult JSON: {e} — it must emit exactly one strict RoutingResult object on stdout",
            ),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Point;
    use std::collections::HashMap;

    fn script(name: &str, body: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("pcbrt_{name}_{}.py", std::process::id()));
        std::fs::write(&path, body).unwrap();
        path
    }

    #[test]
    fn a_script_that_never_finishes_is_stopped() {
        let path = script("hang", "import time\ntime.sleep(20)\n");
        let started = std::time::Instant::now();
        let error = run_script(&path, &[], b"{}", std::time::Duration::from_millis(500)).unwrap_err();
        assert!(error.contains("did not finish"), "{error}");
        assert!(started.elapsed().as_secs() < 5);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn large_input_and_output_do_not_block_each_other() {
        // Writes a megabyte before reading any input.
        let path = script("pipes", "import sys\nsys.stdout.write('x' * 1_000_000)\nsys.stdout.flush()\nsys.stdin.read()\n");
        let output = run_script(&path, &[], &vec![b' '; 1_000_000], std::time::Duration::from_secs(20)).unwrap();
        assert!(output.status.success());
        assert_eq!(output.stdout.len(), 1_000_000);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn parses_valid_runner_json() {
        // Simulate a trivial inline runner by invoking python3 -c via a temp
        // script file that echoes a fixed RoutingResult.
        let dir = std::env::temp_dir().join(format!("pcbrt_test_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("runner.py");
        std::fs::write(&script, r#"
import json, sys
ctx = json.load(sys.stdin)
# emit a minimal but valid shape
out = {
    "segments": [{
        "start": {"x": 0.0, "y": 0.0},
         "end":   {"x": 0.0, "y": 20.0},
        "layer": 0,
        "net": "A",
        "is_active": True
    }],
    "curves": [],
    "vias": []
}
json.dump(out, sys.stdout)
"#)
        .unwrap();

        let ctx = RoutingContext {
            active_area_length_mm: 100.0,
            board_width_mm: 20.0,
            num_layers: 2,
            phases: 3,
            min_trace_mm: 0.1,
            min_space_mm: 0.1,
            expects_continuous: false,
            params: HashMap::new(),
            ..RoutingContext::default()
        };

        match run_python_runner(&script, &ctx) {
            Ok(r) => {
                assert_eq!(r.segments.len(), 1);
                assert_eq!(r.segments[0].net, "A");
                assert_eq!(r.segments[0].start, Point::new(0.0, 0.0));
                crate::Validator::validate(&r, &ctx, false).expect("runner shape validates");
                let dimensions = crate::RoutingDimensions::from_result(&r, &ctx)
                    .expect("runner dimensions calculate");
                assert_eq!(dimensions.phase_band_widths.len(), 1);
                assert!(dimensions.pole_pitch_mm.is_none());
            }
            Err(e) => panic!("unexpected parse failure: {e}"),
        }
    }

    #[test]
    fn rejects_bad_runner_json() {
        let dir = std::env::temp_dir().join(format!("pcbrt_test_bad_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("runner.py");
        std::fs::write(&script, "print('not json at all')\n").unwrap();

        let ctx = RoutingContext {
            active_area_length_mm: 100.0,
            board_width_mm: 20.0,
            num_layers: 2,
            phases: 3,
            min_trace_mm: 0.1,
            min_space_mm: 0.1,
            expects_continuous: false,
            params: HashMap::new(),
            ..RoutingContext::default()
        };

        let err = run_python_runner(&script, &ctx).unwrap_err();
        assert_eq!(err.kind, RoutingErrorKind::Malformed);
        assert!(err.message.contains("RoutingResult"));
    }
}
