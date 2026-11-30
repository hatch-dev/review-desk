const path = require("path");
const os = require("os");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");
const childProcess = require("child_process");

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".heic", ".heif", ".tiff", ".tif"];
const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".ogg", ".ogv", ".avi", ".mkv", ".m4v", ".3gp"];

function classify(ext) {
  if (ext === ".pdf") return "pdf";
  if (VIDEO_EXTS.includes(ext)) return "video";
  if (IMAGE_EXTS.includes(ext)) return "image";
  return "file";
}

// ── Images: sharp ───────────────────────────────
async function compressImage(buffer, ext) {
  let sharp;
  try {
    sharp = require("sharp");
  } catch {
    return null; // sharp not installed — caller falls back to original
  }

  const MAX_DIMENSION = 2400; // px, longest side — plenty for full-bleed web/feed display
  let pipeline = sharp(buffer, { animated: ext === ".gif" || ext === ".webp" })
    .rotate() // apply EXIF orientation, then drop the EXIF data itself
    .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });

  switch (ext) {
    case ".png":
      pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality: 90 });
      break;
    case ".webp":
      pipeline = pipeline.webp({ quality: 82, effort: 5 });
      break;
    case ".gif":
      // sharp can re-encode animated gif but with limited gains; leave as-is
      return null;
    case ".svg":
      return null; // vector, nothing to compress
    default: // jpg/jpeg/heic/heif/bmp/tiff -> normalize to high-quality mozjpeg
      pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true });
  }

  const output = await pipeline.toBuffer();
  return { buffer: output, ext: ext === ".png" ? ".png" : ext === ".webp" ? ".webp" : ".jpg", mimetype: ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg" };
}

// ── Videos: ffmpeg ──────────────────────────────────────────────────────────
// Quality-preserving by design:
//   • the picture is NEVER downscaled and the frame rate is never changed;
//   • a stream that is already web/social friendly (H.264 8-bit 4:2:0 video,
//     AAC audio) is copied bit-for-bit into an MP4 container (no re-encode, so
//     no generation loss) — .mov/.m4v/.mkv uploads of such streams are simply
//     re-wrapped as .mp4, which Instagram/LinkedIn publishing requires;
//   • only streams that can't be used as-is (HEVC, VP9, MPEG-4 part 2, 10-bit /
//     4:2:2 video, non-AAC audio, ...) are re-encoded, at near-lossless settings,
//     so the result is still an MP4 that browsers and social APIs accept.
const VIDEO_CRF = "17";       // visually transparent for H.264 (18 ≈ "visually lossless")
const VIDEO_PRESET = "faster"; // same quality as slower presets at CRF 17, but keeps HD/4K encode times reasonable
const AUDIO_BITRATE = "256k"; // transparent AAC; only used when audio must be re-encoded
// When re-encoding, the video bitrate is capped relative to the SOURCE bitrate
// (CRF alone would chase noise/grain and can balloon the file several-fold).
// More efficient source codecs (HEVC/VP9/AV1) need more bits once expressed as
// H.264 to look the same, so they get more headroom.
const MAXRATE_FACTOR_EFFICIENT_SRC = 1.75;
const MAXRATE_FACTOR_DEFAULT = 1.25;

// Reads codec / pixel format / bitrate of the first video stream, the codec of the
// first audio stream and the duration from `ffmpeg -i` output, so we don't depend on ffprobe
// being installed next to ffmpeg-static. Resolves null when it can't be read.
function probeStreams(ffmpegPath, inPath) {
  return new Promise((resolve) => {
    // ffmpeg exits non-zero when no output file is given — expected here; the
    // stream details we need are printed to stderr either way.
    childProcess.execFile(ffmpegPath, ["-hide_banner", "-i", inPath], { maxBuffer: 8 * 1024 * 1024 }, (_err, _stdout, stderr) => {
      try {
        const lines = String(stderr || "").split(/\r?\n/);
        const videoLine = lines.find((l) => /Stream #\d+:\d+.*: Video:/.test(l) && !/attached pic/i.test(l));
        const audioLine = lines.find((l) => /Stream #\d+:\d+.*: Audio:/.test(l));
        if (!videoLine) return resolve(null);

        // Drop "(...)" groups so the comma-separated fields line up:
        //   "Video: h264 , yuv420p , 1920x1080 [SAR 1:1 DAR 16:9], 11246 kb/s, ..."
        let afterVideo = videoLine.split(/Video:\s*/)[1] || "";
        for (let i = 0; i < 5 && /\([^()]*\)/.test(afterVideo); i++) afterVideo = afterVideo.replace(/\([^()]*\)/g, "");
        const fields = afterVideo.split(",").map((f) => f.trim());

        resolve({
          videoCodec: (fields[0] || "").toLowerCase(),
          pixFmt: (fields[1] || "").toLowerCase(),
          audioCodec: audioLine ? ((/Audio:\s*([a-z0-9_]+)/i.exec(audioLine) || [])[1] || "").toLowerCase() : null,
          videoKbps: Number((/,\s*(\d+)\s*kb\/s/.exec(videoLine) || [])[1]) || null,
          durationSec: (() => {
            const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(lines.join("\n"));
            return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
          })(),
        });
      } catch {
        resolve(null);
      }
    });
  });
}

// Builds the ffmpeg output options for a given plan. Nothing here resizes the
// picture or forces a frame rate — ffmpeg keeps the source's timestamps/fps.
function buildVideoOptions({ copyVideo, copyAudio, maxKbps }) {
  const opts = [
    "-map 0:v:0",   // first video stream only (drops iPhone timecode / data tracks that MP4 can't hold)
    "-map 0:a:0?",  // first audio stream, if there is one
  ];

  if (copyVideo) {
    opts.push("-c:v copy");
  } else {
    opts.push(
      "-c:v libx264",
      `-preset ${VIDEO_PRESET}`,
      `-crf ${VIDEO_CRF}`,
      "-profile:v high",
      "-pix_fmt yuv420p",                          // required by browsers / Instagram / LinkedIn
      "-vf crop=trunc(iw/2)*2:trunc(ih/2)*2"       // H.264 4:2:0 needs even dimensions; exact no-op when already even
    );
    if (maxKbps) opts.push(`-maxrate ${maxKbps}k`, `-bufsize ${maxKbps}k`); // never balloon past the source's bitrate (+ codec headroom)
  }

  if (copyAudio) {
    opts.push("-c:a copy");
  } else {
    opts.push("-c:a aac", `-b:a ${AUDIO_BITRATE}`);
  }

  opts.push("-movflags +faststart"); // web playback starts before full download
  return opts;
}

async function compressVideo(buffer, originalExt) {
  let ffmpeg, ffmpegPath;
  try {
    ffmpeg = require("fluent-ffmpeg");
    ffmpegPath = require("ffmpeg-static");
    if (!ffmpegPath) return null;
    ffmpeg.setFfmpegPath(ffmpegPath);
  } catch {
    return null; // fluent-ffmpeg / ffmpeg-static not installed — fall back to original
  }

  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `in-${uuidv4()}${originalExt}`);
  const outPath = path.join(tmpDir, `out-${uuidv4()}.mp4`);
  fs.writeFileSync(inPath, buffer);

  const run = (outputOptions) =>
    new Promise((resolve, reject) => {
      ffmpeg(inPath).outputOptions(outputOptions).on("end", resolve).on("error", reject).save(outPath);
    });

  try {
    const info = await probeStreams(ffmpegPath, inPath);
    // Unknown streams (probe failed) => take the safe path: re-encode to H.264/AAC.
    const copyVideo = !!info && info.videoCodec === "h264" && ["yuv420p", "yuvj420p"].includes(info.pixFmt);
    const copyAudio = !!info && info.audioCodec === "aac";

    // Ceiling for a re-encode: source video bitrate (or, when the container
    // doesn't report one, the file's overall bitrate) x codec headroom.
    let maxKbps = null;
    if (info) {
      const srcKbps = info.videoKbps || (info.durationSec ? Math.round((buffer.length * 8) / 1000 / info.durationSec) : null);
      const factor = ["hevc", "vp9", "av1"].includes(info.videoCodec) ? MAXRATE_FACTOR_EFFICIENT_SRC : MAXRATE_FACTOR_DEFAULT;
      if (srcKbps) maxKbps = Math.round(srcKbps * factor);
    }

    try {
      await run(buildVideoOptions({ copyVideo, copyAudio, maxKbps }));
    } catch (err) {
      if (!copyVideo && !copyAudio) throw err;
      // A stream copy can occasionally be refused by the MP4 muxer (odd
      // container/stream combinations) — retry once as a full high-quality re-encode.
      console.warn(`[mediaCompress] stream copy failed (${err.message}); retrying as a high-quality re-encode`);
      await run(buildVideoOptions({ copyVideo: false, copyAudio: false, maxKbps }));
      return {
        buffer: fs.readFileSync(outPath), ext: ".mp4", mimetype: "video/mp4", keepEvenIfLarger: true,
      };
    }

    const output = fs.readFileSync(outPath);
    // keepEvenIfLarger: for video the goal is a quality-preserving .mp4, not
    // the smallest file — see compressFile().
    return { buffer: output, ext: ".mp4", mimetype: "video/mp4", keepEvenIfLarger: true };
  } finally {
    fs.unlink(inPath, () => {});
    fs.unlink(outPath, () => {});
  }
}

// ── PDFs: Ghostscript 
async function compressPdf(buffer) {
  let execFile;
  try {
    ({ execFile } = require("child_process"));
  } catch {
    return null;
  }

  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `in-${uuidv4()}.pdf`);
  const outPath = path.join(tmpDir, `out-${uuidv4()}.pdf`);
  fs.writeFileSync(inPath, buffer);

  try {
    await new Promise((resolve, reject) => {
      execFile("gs", [
        "-sDEVICE=pdfwrite",
        "-dCompatibilityLevel=1.5",
        "-dPDFSETTINGS=/ebook", // good quality, meaningfully smaller
        "-dNOPAUSE", "-dQUIET", "-dBATCH",
        `-sOutputFile=${outPath}`,
        inPath,
      ], (err) => (err ? reject(err) : resolve()));
    });

    const output = fs.readFileSync(outPath);
    return { buffer: output, ext: ".pdf", mimetype: "application/pdf" };
  } catch {
    return null; // ghostscript not installed / failed — fall back to original
  } finally {
    fs.unlink(inPath, () => {});
    fs.unlink(outPath, () => {});
  }
}

/**
 * Compresses a multer file buffer based on its extension.
 *
 * @param {{ buffer: Buffer, originalname: string, mimetype: string }} file
 * @returns {Promise<{ buffer: Buffer, ext: string, mimetype: string, compressed: boolean }>}
 */
async function compressFile(file) {
  const originalExt = path.extname(file.originalname).toLowerCase();
  const type = classify(originalExt);
  const original = { buffer: file.buffer, ext: originalExt, mimetype: file.mimetype, compressed: false };

  try {
    let result = null;
    if (type === "image") result = await compressImage(file.buffer, originalExt);
    else if (type === "video") result = await compressVideo(file.buffer, originalExt);
    else if (type === "pdf") result = await compressPdf(file.buffer);

    if (!result) return original;

    // Only use the compressed version if it's actually smaller — never
    // ship a "compressed" file that ended up bigger than the source.
    // Exception: videos are normalised to a quality-preserving .mp4 (needed for
    // Instagram/LinkedIn publishing and wide browser support), so that result is
    // kept even when it isn't smaller than the source.
    const { keepEvenIfLarger, ...compressedResult } = result;
    if (result.buffer.length >= file.buffer.length && !keepEvenIfLarger) return original;

    return { ...compressedResult, compressed: true };
  } catch (err) {
    console.error(`[mediaCompress] compression failed for "${file.originalname}", storing original:`, err.message);
    return original;
  }
}

module.exports = { compressFile };