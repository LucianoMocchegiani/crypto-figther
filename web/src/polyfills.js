import process from "process/browser.js";
import { Buffer } from "buffer";

globalThis.process ??= process;
globalThis.Buffer ??= Buffer;
