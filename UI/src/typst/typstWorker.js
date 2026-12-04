// Compiles the resume with Typst in the browser, the same engine resumezip
// uses. The WebAssembly compiler and the four New Computer Modern faces are
// downloaded once; the template and data are sent with each compile.
import { CompileFormatEnum, createTypstCompiler } from '@myriaddreamin/typst.ts/compiler';
import { loadFonts } from '@myriaddreamin/typst.ts/options.init';
import common from './templates/common.typ?raw';
import jake from './templates/jake.typ?raw';

const WASM_URL =
  'https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm';

const FONT_URLS = [
  new URL('./fonts/NewCM10-Regular.otf', import.meta.url).href,
  new URL('./fonts/NewCM10-Bold.otf', import.meta.url).href,
  new URL('./fonts/NewCM10-Italic.otf', import.meta.url).href,
  new URL('./fonts/NewCM10-BoldItalic.otf', import.meta.url).href,
];

let compilerPromise = null;

async function getCompiler() {
  compilerPromise ??= (async () => {
    const fonts = await Promise.all(
      FONT_URLS.map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load a font (${response.status})`);
        return new Uint8Array(await response.arrayBuffer());
      }),
    );
    const compiler = createTypstCompiler();
    await compiler.init({
      getModule: async () => {
        const response = await fetch(WASM_URL);
        if (!response.ok) throw new Error(`Could not load the Typst compiler (${response.status})`);
        return WebAssembly.compile(await response.arrayBuffer());
      },
      beforeBuild: [loadFonts(fonts, { assets: false })],
    });
    compiler.addSource('/common.typ', common);
    compiler.addSource('/jake.typ', jake);
    return compiler;
  })().catch((error) => {
    compilerPromise = null;
    throw error;
  });
  return compilerPromise;
}

let queue = Promise.resolve();

async function compile({ id, data }) {
  try {
    const compiler = await getCompiler();
    compiler.mapShadow('/resume.json', new TextEncoder().encode(JSON.stringify(data)));
    const { result, diagnostics } = await compiler.compile({
      mainFilePath: '/jake.typ',
      format: CompileFormatEnum.pdf,
      diagnostics: 'unix',
    });
    if (!result) throw new Error(diagnostics?.join('\n') || 'Typst produced no PDF');
    self.postMessage({ id, pdf: result }, [result.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.addEventListener('message', (event) => {
  const request = event.data;
  queue = queue.then(() => compile(request));
});
