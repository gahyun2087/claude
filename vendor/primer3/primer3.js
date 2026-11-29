// ============================================================================
// primer3.js -- async API wrapper around the primer3 WebAssembly build.
//
// This is the public entry point that consumers import. It hides the
// Emscripten glue and exposes a single async function:
//
//   import { design } from "./primer3.js";
//   const output = await design(boulderInputString); // -> raw Boulder-IO text
//
// The wrapper:
//   * loads the Emscripten module factory (./primer3-core.js),
//   * writes the Boulder-IO input into the virtual filesystem,
//   * runs primer3_core via callMain([inputPath]),
//   * captures and returns stdout (the Boulder-IO result).
//
// The bundled module is built with EXIT_RUNTIME=1: primer3_core calls exit()
// when it finishes, which tears the runtime down. We therefore instantiate a
// fresh module instance per design() call, which keeps successive runs fully
// isolated (no leaked FS or global state between designs). WebAssembly
// compilation is cached by the host/browser, so repeated calls stay cheap.
//
// primer3-wasm is GPL-2.0, like primer3 itself. See ../LICENSE.
// ============================================================================

import createPrimer3 from "./primer3-core.js";

const INPUT_PATH = "/input.txt";

/**
 * Run primer3_core on a Boulder-IO input string.
 *
 * @param {string} boulderInput  Full Boulder-IO record(s). Must contain the
 *   trailing `=` record terminator. The thermodynamic parameters path, if used,
 *   should be `PRIMER_THERMODYNAMIC_PARAMETERS_PATH=primer3_config/` -- the
 *   tables are embedded in the module's virtual FS at /primer3_config.
 * @param {object} [opts]
 * @param {(line: string) => void} [opts.onStderr]  Optional sink for stderr
 *   lines emitted by primer3 (warnings / fatal parse errors).
 * @returns {Promise<string>}  primer3's stdout (Boulder-IO formatted result).
 * @throws {Error} If the module fails to load or primer3_core exits non-zero.
 */
export async function design(boulderInput, opts = {}) {
  if (typeof boulderInput !== "string") {
    throw new TypeError("design() expects a Boulder-IO string");
  }
  // primer3 reads line-oriented input; guarantee a final newline.
  const input = boulderInput.endsWith("\n") ? boulderInput : boulderInput + "\n";

  const stdout = [];
  const stderr = [];

  const Module = await createPrimer3({
    noInitialRun: true,
    print: (line) => stdout.push(line),
    printErr: (line) => {
      stderr.push(line);
      if (opts.onStderr) opts.onStderr(line);
    },
  });

  Module.FS.writeFile(INPUT_PATH, input);

  let exitCode = 0;
  try {
    exitCode = Module.callMain([INPUT_PATH]);
    // callMain returns the main() return value; with EXIT_RUNTIME the actual
    // process exit is delivered as an ExitStatus throw (handled below).
    if (typeof exitCode !== "number") exitCode = 0;
  } catch (e) {
    // Emscripten throws ExitStatus to unwind after exit(). Code 0 == success.
    if (e && typeof e.status === "number") {
      exitCode = e.status;
    } else {
      throw e;
    }
  }

  if (exitCode !== 0) {
    const msg = stderr.join("\n").trim();
    throw new Error(
      `primer3_core exited with code ${exitCode}` + (msg ? `:\n${msg}` : "")
    );
  }

  // Reassemble line-oriented stdout. primer3 terminates every record with a
  // line containing just "=", and the stream ends with a trailing newline.
  return stdout.length ? stdout.join("\n") + "\n" : "";
}

export default { design };
