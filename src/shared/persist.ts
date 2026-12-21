import fs from "node:fs";

export function safeMkdir(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

export function safeWriteFile(file: string, body: string): boolean {
  try {
    fs.writeFileSync(file, body);
    return true;
  } catch {
    return false;
  }
}

export function safeReadFile(file: string): string | null {
  try {
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}
