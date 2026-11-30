/**
 * admin-config.ts
 * 관리자 비밀번호 설정 관리 모듈
 *
 * 우선순위:
 *  1. 파일(data/admin-config.json) - 설치 환경에서 변경된 비밀번호 저장
 *  2. 환경변수 ADMIN_PASSWORD - Replit Secrets 또는 .env
 *  3. 설치 환경의 초기 비밀번호 ADMIN_INITIAL_PASSWORD
 */

import * as fs from "fs";
import * as path from "path";

const CONFIG_PATH = path.join(process.cwd(), "data", "admin-config.json");

interface AdminConfig {
  passwordHash?: string;        // 변경된 비밀번호 (평문 저장 - 추후 bcrypt 대응 가능)
  passwordChangedAt?: string;   // 변경 일시 ISO string
  isDefaultPassword: boolean;   // 초기 비밀번호 사용 여부
}

/** data/admin-config.json 읽기 (없으면 undefined) */
function readConfig(): AdminConfig | undefined {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
      return JSON.parse(raw) as AdminConfig;
    }
  } catch {
    // ignore
  }
  return undefined;
}

/** data/admin-config.json 쓰기 */
function writeConfig(config: AdminConfig): void {
  try {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
  } catch (e) {
    console.error("[AdminConfig] 설정 저장 실패:", e);
  }
}

/**
 * 현재 유효한 관리자 비밀번호 반환
 */
export function getAdminPassword(): string {
  // 1. 파일에 변경된 비밀번호가 있으면 우선 사용
  const config = readConfig();
  if (config?.passwordHash && !config.isDefaultPassword) {
    return config.passwordHash;
  }

  // 2. 환경변수 ADMIN_PASSWORD
  if (process.env.ADMIN_PASSWORD) {
    return process.env.ADMIN_PASSWORD;
  }

  // 3. 기본 초기 비밀번호
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!initialPassword) throw new Error("ADMIN_INITIAL_PASSWORD must be set");
  return initialPassword;
}

/**
 * 현재 초기 비밀번호를 사용 중인지 여부
 * → 설치 환경에서 비밀번호 변경 안내 여부 결정에 사용
 */
export function isUsingDefaultPassword(): boolean {
  const config = readConfig();

  // 파일에 "변경됨" 기록이 있으면 초기 비밀번호 아님
  if (config && !config.isDefaultPassword) {
    return false;
  }

  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
  return Boolean(initialPassword && getAdminPassword() === initialPassword);
}

/**
 * Replit 환경 여부 (REPL_ID 환경변수로 감지)
 */
export function isReplitEnvironment(): boolean {
  return !!process.env.REPL_ID;
}

/**
 * 설치 환경에서 비밀번호 변경 안내가 필요한지 여부
 * - Replit 환경: 항상 false (Secrets로 관리)
 * - 설치 환경 + 초기 비밀번호 사용 중: true
 */
export function requiresPasswordChangePrompt(): boolean {
  if (isReplitEnvironment()) return false;
  return isUsingDefaultPassword();
}

/**
 * 비밀번호 변경 저장
 */
export function changeAdminPassword(newPassword: string): void {
  writeConfig({
    passwordHash: newPassword,
    passwordChangedAt: new Date().toISOString(),
    isDefaultPassword: false,
  });
  console.log("[AdminConfig] 관리자 비밀번호가 변경되었습니다.");
}

/**
 * 비밀번호 검증
 */
export function verifyAdminPassword(inputPassword: string): boolean {
  const password = getAdminPassword();
  return Boolean(password && inputPassword === password);
}
