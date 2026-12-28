import { repairMatroska } from './matroskaSync';

self.onmessage = ({ data }: MessageEvent<File>) =>
  repairMatroska(data)
    .then(media => self.postMessage(media))
    .catch(() => self.postMessage({ blob: data, gaps: [] }))
    // If even the original can't be posted, trigger the player's worker.onerror fallback.
    .catch(error => self.reportError(error));
