import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const pdfModule = require('pdf-parse');
console.log('PDF module keys:', Object.keys(pdfModule));
console.log('PDFParse type:', typeof pdfModule.PDFParse);
console.log('Default type:', typeof pdfModule.default);
console.log('Module itself type:', typeof pdfModule);

// Try to use it
if (typeof pdfModule.PDFParse === 'function') {
  console.log('✓ PDFParse is a function - correct!');
} else if (typeof pdfModule === 'function') {
  console.log('✓ Module itself is a function');
} else {
  console.log('✗ No function found');
}
