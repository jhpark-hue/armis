import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);

const pdfModule = require('pdf-parse');

console.log('=== Testing different usage patterns ===');
console.log('1. PDFParse as function:', typeof pdfModule.PDFParse);
console.log('2. Module as function:', typeof pdfModule);

// Create a minimal PDF buffer for testing
const testBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 44 >>\nstream\nBT\n/F1 12 Tf\n100 700 Td\n(Test PDF) Tj\nET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\n0000000214 00000 n\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n307\n%%EOF');

// Test method 1: use PDFParse with new
try {
  const parser = new pdfModule.PDFParse();
  console.log('✓ Method 1: new PDFParse() works, type:', typeof parser);
} catch (e) {
  console.log('✗ Method 1 failed:', e.message);
}

// Test method 2: call PDFParse as function
try {
  const result = await pdfModule.PDFParse(testBuffer);
  console.log('✓ Method 2: PDFParse(buffer) works');
  console.log('   Result type:', typeof result);
} catch (e) {
  console.log('✗ Method 2 failed:', e.message);
}

// Test method 3: check for default export
if (pdfModule.default) {
  try {
    const result = await pdfModule.default(testBuffer);
    console.log('✓ Method 3: default export works');
  } catch (e) {
    console.log('✗ Method 3 failed:', e.message);
  }
}

// Look for the actual parse function
console.log('\n=== Checking for parse methods ===');
for (const key of Object.keys(pdfModule)) {
  const val = pdfModule[key];
  if (typeof val === 'function' && key.toLowerCase().includes('parse')) {
    console.log(`Found parse function: ${key}`);
  }
}
