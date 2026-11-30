import { createRequire } from 'module';
const require = createRequire(import.meta.url);

try {
  const pdf = require('pdf-parse');
  console.log('✓ Module loaded successfully');
  console.log('Type:', typeof pdf);
  console.log('Is function:', typeof pdf === 'function');
  
  if (typeof pdf === 'object') {
    console.log('Keys:', Object.keys(pdf));
  }
} catch (error) {
  console.error('✗ Error:', error.message);
}
