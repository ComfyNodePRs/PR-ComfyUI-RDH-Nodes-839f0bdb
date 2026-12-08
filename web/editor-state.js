export const VERSION = '0.6.1';
// Preset changes take priority when restoring a saved graph or when both controls
// change in one transaction. A later manual edit of either component selects Custom.
export function ratioEdits(current, previous = null) {
  if (current.aspect_ratio === 'Custom') return {};
  if (previous && current.aspect_ratio === previous.aspect_ratio && (
    Number(current.ratio_width) !== Number(previous.ratio_width) ||
    Number(current.ratio_height) !== Number(previous.ratio_height)
  )) return {aspect_ratio: 'Custom'};
  const [rw, rh] = String(current.aspect_ratio).split(':').map(Number);
  if (!Number.isInteger(rw) || !Number.isInteger(rh)) return {};
  const patch = {};
  if (Number(current.ratio_width) !== rw) patch.ratio_width = rw;
  if (Number(current.ratio_height) !== rh) patch.ratio_height = rh;
  return patch;
}
