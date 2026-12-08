# RDH Performance Monitor

[Back to README](../README.md)

Add the monitor before starting a run and wait for live readings. No connections are needed. Measurements are collected on the server approximately once per second; recording of a captured run continues when the browser is hidden. Starting a new recorded run resets its statistics. The monitor is not a simultaneous multi-run profiler.

## Memory readings

**Now** is the current measurement. **Run peak** is the highest sampled value during the recorded run, so a later idle reading can exceed it. Short spikes may fall between samples. A sample that starts just before a run finishes may include measurements taken immediately afterwards.

| Metric | What it measures |
| --- | --- |
| System RAM used | System-wide physical memory: total minus available. |
| ComfyUI server RSS | Resident memory of the server process. |
| GPU tensors | Memory reported by the backend as allocated to tensors. |
| Metal driver / GPU allocator reserved | Metal driver allocations on MPS; CUDA allocator reserved memory on CUDA. These are different backend-specific measures. |
| System swap | Amount of system-wide swap in use. |

GPU and RSS figures are not additive. Apple Silicon uses unified physical memory. The MPS recommended GPU working-set size is reported by the backend; it is not a hard system RAM limit or a guarantee of application performance. CUDA uses the reported device memory capacity. On MPS, GPU graph segments above the recommended working-set size are amber. Other bounded memory graphs retain the existing capacity-based colors. The numerical reference remains in Copy report and the Metal driver or GPU allocator row tooltip.

## System swap

Select **Usage** for occupied swap (GiB), or **I/O** for transfer rates (MiB/s). Swap In is solid blue; Swap Out is dashed amber. During execution the legend shows the latest measured interval rates; after a run it shows measured peak interval rates.

On macOS and Linux, I/O is system-wide logical page traffic, not physical disk throughput or traffic attributable to ComfyUI alone. In the I/O legend and report, 0.00 MiB/s represents measured inactivity; nonzero rates that would round to zero are shown as `<0.01 MiB/s`. Missing data is not zero. Totals and coverage in the report include only valid observed intervals and exclude unmeasured run edges.

## Chart and execution intervals

Select a memory row to switch the chart. Scroll to zoom, drag to pan and double-click to reset. Expand **Executed nodes** to see durations and shares of total run time, sorted by duration; select an entry to highlight its interval.

Timing is based on server execution events. It excludes queue waiting and does not isolate GPU kernel execution. Cached nodes are not timed; execution shares need not sum to 100%. The chart retains recent samples (up to approximately four hours at 1 Hz), while numeric run peaks are tracked separately.

## Reports and data quality

**Copy report** includes generation timing, sampler progress intervals, memory peaks, swap totals and coverage, sample counts, missed slots and collector timing. Collector CPU time measures sampling-thread work only; it is not a measurement of total monitor overhead or slowdown.

Warnings appear for stale or unavailable telemetry, truncated history or execution events, or when at least 5% of expected sample slots are missed. Grey dashed memory-chart segments indicate gaps. The report and samples are held in memory rather than persisted by the monitor. RDH does not send telemetry to external services.

## Where measurements are collected

The monitor measures the computer running the ComfyUI server, not the device displaying the browser interface. Measurements are returned through the ComfyUI HTTP API to the browser. If you make your ComfyUI server accessible over a network, clients with server access can request system telemetry. Client IDs select run history; the monitor does not add its own authentication or access control.

## Platforms

I've tested the monitor on my Mac (Apple Silicon / MPS), using ComfyUI 0.47.0 with frontend 1.59.15. Other ComfyUI and frontend versions have not been verified. CUDA memory collection is implemented, but I haven't tested it on NVIDIA hardware yet. Swap I/O is implemented for macOS and Linux; unavailable counters are shown as missing.
