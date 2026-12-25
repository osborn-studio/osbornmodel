export const MIN_PASSWORD_LENGTH = 6;

export function isAcceptableNewPassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH && password !== "12345678";
}
