export function extractFirebaseErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const raw = String((error as { code?: unknown }).code ?? '').trim();
    if (raw) return raw;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const bracketMatch = msg.match(/\((auth\/[a-z0-9-]+|firestore\/[a-z0-9-]+)\)/i);
  if (bracketMatch) return bracketMatch[1].toLowerCase();
  if (msg.includes('PASSWORD_LOGIN_DISABLED')) return 'auth/operation-not-allowed';
  if (msg.includes('INVALID_LOGIN_CREDENTIALS')) return 'auth/invalid-credential';
  if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
    return 'permission-denied';
  }
  return '';
}

export function formatFirebaseAuthError(error: unknown, projectId: string): string {
  const code = extractFirebaseErrorCode(error);
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const cleanProject = projectId.trim() || 'bilinmeyen-proje';

  if (code === 'auth/operation-not-allowed' || msg.includes('PASSWORD_LOGIN_DISABLED')) {
    return `Bağlı Firebase projesinde (${cleanProject}) E-posta/Şifre giriş yöntemi kapalı. Firebase Console'da "${cleanProject}" projesini seçip Authentication → Sign-in method → E-posta/Şifre seçeneğini etkinleştirin. [auth/operation-not-allowed]`;
  }
  if (code === 'auth/configuration-not-found') {
    return `Bağlı Firebase projesinde (${cleanProject}) Authentication servisi henüz başlatılmamış. Firebase Console'da Authentication → Get Started adımını tamamlayın. [auth/configuration-not-found]`;
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    msg.includes('invalid-credential')
  ) {
    return `E-posta adresi veya şifre hatalı ya da bu kullanıcı "${cleanProject}" projesinde kayıtlı değil. [${code || 'auth/invalid-credential'}]`;
  }
  if (code === 'auth/invalid-email') {
    return 'Geçersiz e-posta adresi biçimi. [auth/invalid-email]';
  }
  if (code === 'auth/email-already-in-use') {
    return `Bu e-posta adresi "${cleanProject}" Firebase projesinde zaten kayıtlı. [auth/email-already-in-use]`;
  }
  if (code === 'auth/weak-password') {
    return 'Şifre en az 6 karakter uzunluğunda olmalıdır. [auth/weak-password]';
  }
  if (code === 'auth/too-many-requests') {
    return 'Çok fazla başarısız deneme yapıldı. Lütfen birkaç dakika bekleyip tekrar deneyin. [auth/too-many-requests]';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Güvenlik nedeniyle bu işlem için mevcut şifrenizle yeniden doğrulama gereklidir. [auth/requires-recent-login]';
  }
  if (code === 'auth/network-request-failed') {
    return 'Firebase sunucusuna internet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin. [auth/network-request-failed]';
  }
  if (code === 'auth/user-disabled') {
    return 'Bu hesap Firebase Authentication üzerinde devre dışı bırakılmıştır. [auth/user-disabled]';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Bu alan adı "${cleanProject}" projesindeki Yetkili Alan Adları (Authorized Domains) listesinde değil. [auth/unauthorized-domain]`;
  }
  if (code === 'auth/admin-restricted-operation') {
    return `Bu işlem "${cleanProject}" Firebase projesinde kısıtlanmıştır. [auth/admin-restricted-operation]`;
  }
  if (code === 'permission-denied' || msg.includes('Missing or insufficient permissions')) {
    return 'Firestore erişim izni reddedildi. Hesap yetkisini veya güvenlik kurallarını kontrol edin. [permission-denied]';
  }
  if (code === 'unavailable' || msg.includes('the client is offline')) {
    return 'Firestore bulut bağlantısı şu an kurulamadı. İnternet bağlantınızı kontrol edin. [unavailable]';
  }
  if (code) {
    return `Firebase kimlik doğrulama hatası oluştu. [${code}]`;
  }
  return 'Kimlik doğrulama işlemi tamamlanamadı. Lütfen bilgilerinizi ve internet bağlantınızı kontrol edin.';
}
