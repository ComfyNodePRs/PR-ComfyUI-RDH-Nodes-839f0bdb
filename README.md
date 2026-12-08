<p align="center">
  <img src="assets/rdh-readme-banner.png" alt="Red Devil House" width="100%">
</p>

# ComfyUI-RDH-Nodes

A growing collection of ComfyUI nodes I build for my own workflows and share here for anyone who finds them useful.

## Overview

| Node | What it does |
| --- | --- |
| [RDH Resolution Calculator](#rdh-resolution-calculator) | Calculate image dimensions from a pixel budget and aspect ratio. |
| [RDH Prompt](#rdh-prompt) | Pass a multiline text prompt to an encoder. |
| [RDH Performance Monitor](#rdh-performance-monitor) | Track memory, swap activity and node execution times. |

[About](#about) · [Installation](#installation) · [Compatibility](#compatibility) · [License](#license)

## About

Hello, and welcome to Red Devil House!

This is my first public GitHub repository. I've benefited from the work of the open-source community for so long that I felt it was time to give something back.

I work in the visual arts, across quite a broad range of disciplines. Red Devil House is a personal side project that became possible thanks to AI. It has allowed me to explore areas I had previously only touched upon, and I see a lot of potential in that.

Alongside my regular work, I use Red Devil House to develop my skills with AI. I'll be sharing some of what I learn and build along the way here on GitHub.

[↑ Back to overview](#overview)

## RDH Resolution Calculator

I got tired of calculating image dimensions and aspect ratios every time I wanted to change the format of an image. More importantly, I needed to keep the total pixel count under control so that my machine could handle the generation.

I initially wrote a standalone script for this. After using it for a while, I realised it would be much more convenient to have it as a node directly inside ComfyUI.

<p align="center">
  <img src="assets/screenshots/rdh-screenshot-resolution.png" alt="RDH Resolution Calculator with IMAGE connected, showing 880 × 1136 output" width="540">
</p>

Choose a **Pixel Budget**, set the proportions and select the pixel multiple. The preview shows the calculated width and height, actual pixel count and deviation from the target.

- Use an aspect ratio preset or enter custom proportions.
- Open or drop a local reference image to read its aspect ratio, then adjust the proportions if needed.
- Connect an `IMAGE` output to follow its proportions automatically. Disconnect it to keep the displayed ratio and edit it manually.
- Connect the `width` and `height` outputs to compatible size inputs in your workflow.

[Parameters, presets and rounding →](docs/resolution-calculator.md)

[↑ Back to overview](#overview)

## RDH Prompt

<table>
  <tr>
    <td width="46%" align="center" valign="top">
      <img src="assets/screenshots/rdh-screenshot-prompt.png" alt="RDH Prompt with a multiline fashion photography prompt" width="360">
    </td>
    <td valign="top">
      <p>Nothing particularly special here. I just wanted a simple text node for workflows where I don't use a negative prompt, without an extra empty text field taking up space.</p>
      <p>Connect the <code>prompt</code> output to your text encoder. The node passes the text through unchanged.</p>
    </td>
  </tr>
</table>

[↑ Back to overview](#overview)

## RDH Performance Monitor

This node came about while I was trying to get larger models running on my machine. I was running out of memory, the system was using swap, and I needed a better way to understand what was happening while experimenting with different model weights.

So I put together a monitor inside ComfyUI. It shows memory usage during generation, records peak values and lets me see how much time is spent executing individual nodes.

I find it particularly useful when comparing different models and generation settings.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="assets/screenshots/rdh-screenshot-monitor-usage.png" alt="Running generation with the System RAM usage graph selected" height="500">
      <br>
      <sub>System RAM usage during generation (GiB).</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="assets/screenshots/rdh-screenshot-monitor-io.png" alt="Running generation with blue swap-in and amber swap-out rate curves" height="500">
      <br>
      <sub>Swap-in and swap-out rates during generation (MiB/s).</sub>
    </td>
  </tr>
</table>

Add this node to your workflow before starting a generation. It monitors execution without being connected to other nodes. Wait for live readings before pressing Run.

Select a memory row to view its history. Under **System swap**, switch between **Usage** (GiB) and **I/O** (MiB/s).

Expand **Executed nodes** to see each node’s duration and share of the run. Use **Copy report** to copy the measurements as text.

[Metrics, chart controls and measurement limits →](docs/performance-monitor.md)

[↑ Back to overview](#overview)

## Installation

Open a terminal in your ComfyUI `custom_nodes` directory.

```bash
git clone https://github.com/RedDevilHouse/ComfyUI-RDH-Nodes.git
```

Restart ComfyUI and search for `RDH` in the node menu.

No additional packages or model downloads are required for a standard ComfyUI installation.

[↑ Back to overview](#overview)

## Compatibility

I've tested these nodes on my Mac (Apple Silicon / MPS), using ComfyUI 0.47.0 with frontend 1.59.15. CUDA memory metrics are implemented, but I haven't tested them on NVIDIA hardware yet. Swap I/O uses macOS or Linux system counters when available. Other ComfyUI and frontend versions have not been verified.

[↑ Back to overview](#overview)

## License

The code and documentation, including the documentation screenshots, are licensed under the GNU General Public License, version 3 only (GPL-3.0-only), except for the brand materials described below.

You are free to:

- Use the nodes for personal or commercial work.
- Study and modify the source code.
- Share original or modified versions, including commercially.

If you distribute the software, you must follow the GPLv3 terms, including keeping covered modifications under the GPL and making the corresponding source available. Private modifications do not have to be published.

The Red Devil House name, logo and banner are separate from the software and documentation license. See [LICENSE](LICENSE) and [COPYRIGHT.md](COPYRIGHT.md) for the full terms. The software is provided without warranty.

[↑ Back to overview](#overview)
