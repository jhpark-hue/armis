/**
 * AES-256 암호화 서비스
 * 
 * 개인정보 보호를 위한 강력한 암호화 기능 제공
 * - AES-256-GCM 알고리즘 (인증된 암호화)
 * - 안전한 키 관리 (환경변수/시크릿)
 * - 가명화 매핑 테이블 지원
 */

import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;
const KEY_LENGTH = 32;

export interface EncryptionResult {
  encrypted: string;
  iv: string;
  authTag: string;
}

export interface PseudonymMapping {
  pseudonym: string;
  originalHash: string;
  createdAt: Date;
}

class EncryptionService {
  private encryptionKey: Buffer | null = null;
  private pseudonymMap: Map<string, string> = new Map();

  constructor() {
    this.initializeKey();
  }

  private initializeKey(): void {
    const keyEnv = process.env.PII_ENCRYPTION_KEY;
    
    if (keyEnv) {
      try {
        this.encryptionKey = Buffer.from(keyEnv, 'base64');
        if (this.encryptionKey.length !== KEY_LENGTH) {
          console.warn('[Encryption] Invalid key length, generating new key');
          this.encryptionKey = null;
        }
      } catch (e) {
        console.warn('[Encryption] Failed to parse encryption key from env');
        this.encryptionKey = null;
      }
    }

    if (!this.encryptionKey) {
      console.log('[Encryption] No encryption key found. PII will use masking only.');
      console.log('[Encryption] To enable encryption, set PII_ENCRYPTION_KEY secret (base64, 32 bytes)');
    }
  }

  isEncryptionEnabled(): boolean {
    return this.encryptionKey !== null;
  }

  static generateKey(): string {
    const key = crypto.randomBytes(KEY_LENGTH);
    return key.toString('base64');
  }

  encrypt(plaintext: string): EncryptionResult | null {
    if (!this.encryptionKey) {
      return null;
    }

    try {
      const iv = crypto.randomBytes(IV_LENGTH);
      const cipher = crypto.createCipheriv(ALGORITHM, this.encryptionKey, iv);
      
      let encrypted = cipher.update(plaintext, 'utf8', 'base64');
      encrypted += cipher.final('base64');
      
      const authTag = cipher.getAuthTag();

      return {
        encrypted,
        iv: iv.toString('base64'),
        authTag: authTag.toString('base64'),
      };
    } catch (error) {
      console.error('[Encryption] Encryption failed:', error);
      return null;
    }
  }

  decrypt(encrypted: string, iv: string, authTag: string): string | null {
    if (!this.encryptionKey) {
      return null;
    }

    try {
      const decipher = crypto.createDecipheriv(
        ALGORITHM,
        this.encryptionKey,
        Buffer.from(iv, 'base64')
      );
      
      decipher.setAuthTag(Buffer.from(authTag, 'base64'));
      
      let decrypted = decipher.update(encrypted, 'base64', 'utf8');
      decrypted += decipher.final('utf8');
      
      return decrypted;
    } catch (error) {
      console.error('[Encryption] Decryption failed:', error);
      return null;
    }
  }

  generatePseudonym(originalValue: string, prefix: string = 'PII'): string {
    const hash = crypto.createHash('sha256').update(originalValue).digest('hex').substring(0, 8);
    const timestamp = Date.now().toString(36).substring(-4);
    return `${prefix}_${hash}_${timestamp}`;
  }

  hashValue(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  encryptPII(value: string, piiType: string): {
    pseudonym: string;
    encryptedValue: EncryptionResult | null;
    maskedValue: string;
  } {
    const pseudonym = this.generatePseudonym(value, piiType.toUpperCase());
    const encryptedValue = this.encrypt(value);
    const maskedValue = this.maskValue(value, piiType);

    return {
      pseudonym,
      encryptedValue,
      maskedValue,
    };
  }

  private maskValue(value: string, piiType: string): string {
    if (!value || typeof value !== 'string') return value;
    
    const trimmed = value.trim();
    
    switch (piiType) {
      case 'name':
        if (trimmed.length <= 1) return trimmed;
        return trimmed[0] + '*'.repeat(trimmed.length - 1);
      
      case 'phone':
        const phoneMatch = trimmed.match(/^(0\d{1,2})-?(\d{3,4})-?(\d{4})$/);
        if (phoneMatch) {
          return `${phoneMatch[1]}-${'*'.repeat(phoneMatch[2].length)}-${phoneMatch[3]}`;
        }
        return trimmed.substring(0, 4) + '****' + trimmed.substring(trimmed.length - 4);
      
      case 'ssn':
        const ssnMatch = trimmed.match(/^(\d{6})-?(\d{7})$/);
        if (ssnMatch) {
          return `${ssnMatch[1]}-*******`;
        }
        return trimmed.substring(0, 7) + '*******';
      
      case 'email':
        const emailMatch = trimmed.match(/^([a-zA-Z0-9._-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/);
        if (emailMatch) {
          const localPart = emailMatch[1];
          const domain = emailMatch[2];
          const visibleChars = Math.min(2, Math.floor(localPart.length / 2));
          return localPart.substring(0, visibleChars) + '**@' + domain;
        }
        return trimmed;
      
      case 'age':
        const ageMatch = trimmed.match(/^(\d{1,3})(세|살)$/);
        if (ageMatch) {
          const age = parseInt(ageMatch[1], 10);
          const unit = ageMatch[2];
          const roundedAge = Math.round(age / 10) * 10;
          return `${roundedAge}${unit}`;
        }
        return trimmed;
      
      case 'birthDate':
        const yyyymmddMatch = trimmed.match(/^(19|20)(\d{2})(\d{2})(\d{2})$/);
        if (yyyymmddMatch) {
          return `${yyyymmddMatch[1]}${yyyymmddMatch[2]}****`;
        }
        const dateMatch = trimmed.match(/^((19|20)\d{2})([-./])(0[1-9]|1[0-2])([-./])(0[1-9]|[12]\d|3[01])$/);
        if (dateMatch) {
          const separator = dateMatch[3];
          return `${dateMatch[1]}${separator}**${separator}**`;
        }
        return trimmed.substring(0, 4) + '****';
      
      default:
        return trimmed;
    }
  }
}

export interface SecurePIIData {
  pseudonymId: string;
  encryptedData: string | null;
  iv: string | null;
  authTag: string | null;
  maskedValue: string;
  piiType: string;
  originalHash: string;
  createdAt: Date;
}

export const encryptionService = new EncryptionService();

export function encryptDatasetPII(
  columns: string[],
  data: any[][],
  piiColumnIndices: number[],
  piiTypes: Map<number, string>
): {
  processedData: any[][];
  piiMappings: SecurePIIData[];
} {
  const piiMappings: SecurePIIData[] = [];
  
  const processedData = data.map((row, rowIndex) => {
    return row.map((value, colIndex) => {
      if (!piiColumnIndices.includes(colIndex)) {
        return value;
      }

      const piiType = piiTypes.get(colIndex) || 'unknown';
      const stringValue = String(value || '');
      
      if (!stringValue.trim()) {
        return value;
      }

      const { pseudonym, encryptedValue, maskedValue } = encryptionService.encryptPII(stringValue, piiType);
      
      piiMappings.push({
        pseudonymId: pseudonym,
        encryptedData: encryptedValue?.encrypted || null,
        iv: encryptedValue?.iv || null,
        authTag: encryptedValue?.authTag || null,
        maskedValue,
        piiType,
        originalHash: encryptionService.hashValue(stringValue),
        createdAt: new Date(),
      });

      return maskedValue;
    });
  });

  return { processedData, piiMappings };
}

export function isEncryptionAvailable(): boolean {
  return encryptionService.isEncryptionEnabled();
}

export function generateNewEncryptionKey(): string {
  return EncryptionService.generateKey();
}
