import type { GhostscriptModule } from "@bentopdf/gs-wasm";

export type GhostscriptFactory = (options: {
  print: (text: string) => void;
  printErr: (text: string) => void;
  instantiateWasm: (
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ) => object;
}) => Promise<GhostscriptModule>;

export async function downsample(
  factory: GhostscriptFactory,
  compiled: WebAssembly.Module,
  bytes: Uint8Array,
  dpi: number,
  onProgress: (fraction: number) => void,
): Promise<Uint8Array> {
  let total = 0;
  let outOfMemory = false;
  const watch = (line: string) => {
    const range = /^Processing pages \d+ through (\d+)/.exec(line);
    if (range) total = Number(range[1]);
    const page = /^Page (\d+)$/.exec(line);
    if (page && total) onProgress((Number(page[1]) - 1) / total);
    if (/VMerror|insufficient memory|out of memory/i.test(line)) outOfMemory = true;
  };

  // A fresh instance per job keeps one document's state away from the next.
  const gs = await new Promise<GhostscriptModule>((resolve, reject) => {
    factory({
      print: watch,
      printErr: watch,
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(compiled, imports).then((i) => done(i, compiled), reject);
        return {};
      },
    }).then(resolve, reject);
  });

  gs.FS.writeFile("/in.pdf", bytes);
  const code = gs.callMain([
    "-sDEVICE=pdfwrite",
    "-dCompatibilityLevel=1.5",
    "-dSAFER",
    "-dBATCH",
    "-dNOPAUSE",
    "-dAutoRotatePages=/None",
    "-dDetectDuplicateImages=true",
    "-dDownsampleColorImages=true",
    "-dDownsampleGrayImages=true",
    "-dDownsampleMonoImages=true",
    "-dColorImageDownsampleType=/Bicubic",
    "-dGrayImageDownsampleType=/Bicubic",
    `-dColorImageResolution=${dpi}`,
    `-dGrayImageResolution=${dpi}`,
    `-dMonoImageResolution=${dpi * 2}`,
    "-dColorImageDownsampleThreshold=1.0",
    "-dGrayImageDownsampleThreshold=1.0",
    "-dMonoImageDownsampleThreshold=1.0",
    "-sOutputFile=/out.pdf",
    "/in.pdf",
  ]);
  if (code !== 0 || total === 0)
    throw new Error(outOfMemory ? "out of memory" : "compression failed");
  onProgress(1);
  return gs.FS.readFile("/out.pdf").slice();
}
