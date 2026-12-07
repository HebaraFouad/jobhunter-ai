// CV storage. Text extraction uses pdftotext (installed in the Docker image) when available.
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { getProfile, saveProfile, userDir } from './store.js';

const run = promisify(execFile);
export const cvPath = () => join(userDir(), 'cv.pdf');

export async function saveCv(fileName, base64) {
  const buffer = Buffer.from(String(base64 || ''), 'base64');
  if (buffer.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('Le CV doit être un fichier PDF.'), { status: 400 });
  if (buffer.length > 5_000_000) throw Object.assign(new Error('CV trop lourd (5 Mo maximum).'), { status: 413 });
  await mkdir(userDir(), { recursive: true, mode: 0o700 });
  await writeFile(cvPath(), buffer, { mode: 0o600 });
  let cvText = '';
  try { cvText = (await run('pdftotext', ['-layout', '-enc', 'UTF-8', cvPath(), '-'], { timeout: 20_000, maxBuffer: 2_000_000 })).stdout.trim().slice(0, 12_000); } catch { /* extraction unavailable */ }
  const profile = await getProfile();
  profile.cvFileName = String(fileName || 'CV.pdf').replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 100);
  profile.cvText = cvText;
  await saveProfile(profile);
  return { cvFileName: profile.cvFileName, textExtracted: Boolean(cvText) };
}

export const readCv = () => readFile(cvPath()).catch(() => null);
