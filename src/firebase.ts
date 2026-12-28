import { deleteApp, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createPersistentFirestore();
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    msg.includes('invalid-credential')
  ) {
    return 'E-posta adresi veya şifre hatalı. Lütfen bilgilerinizi kontrol edin.';
  }
  if (code === 'auth/invalid-email') {
    return 'Geçersiz e-posta adresi biçimi.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Bu e-posta adresi Firebase üzerinde zaten kayıtlı.';
  }
  if (code === 'auth/weak-password') {
    return 'Şifre en az 6 karakter uzunluğunda olmalıdır.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Çok fazla başarısız deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Güvenlik nedeniyle bu işlem için mevcut şifrenizle yeniden doğrulama gereklidir.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase Console üzerinden E-posta/Şifre giriş yöntemi henüz etkinleştirilmemiş.';
  }
  if (code === 'auth/network-request-failed') {
    return 'İnternet bağlantısı kurulamadı. Lütfen bağlantınızı kontrol edip tekrar deneyin.';
  }
  if (code === 'auth/user-disabled') {
    return 'Bu hesap devre dışı bırakılmıştır.';
  }
  return 'Kimlik doğrulama işlemi tamamlanamadı. Lütfen bilgilerinizi kontrol edin.';
}

export async function signInWithGoogle(expectedEmail?: string) {
  const provider = new GoogleAuthProvider();
  const params: Record<string, string> = { prompt: 'select_account' };
  const cleanHint = expectedEmail?.trim().toLowerCase();
  if (cleanHint && cleanHint.includes('@')) {
    params.login_hint = cleanHint;
  }
  provider.setCustomParameters(params);
  return signInWithPopup(auth, provider);
}

export async function signInWithEmailPassword(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export async function updateCurrentUserPassword(
  newPassword: string,
  currentPassword?: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Aktif Firebase oturumu bulunamadı.');
  }
  if (currentPassword && currentUser.email) {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
  }
  await updatePassword(currentUser, newPassword);
}

export async function sendDealerPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

/**
 * Creates a REAL Firebase Authentication account for a new dealer using an
 * isolated secondary Firebase App instance so the Super Admin's active primary
 * session is NEVER signed out or interrupted.
 */
export async function createFirebaseDealerAccount(
  email: string,
  temporaryPassword: string
): Promise<{ uid: string; email: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const secondaryAppName = `dealer-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      cleanEmail,
      temporaryPassword
    );
    return {
      uid: credential.user.uid,
      email: (credential.user.email ?? cleanEmail).trim().toLowerCase(),
    };
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore secondary sign-out cleanup errors
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // Ignore secondary app cleanup errors
    }
  }
}

export async function sendCurrentUserEmailVerification(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Aktif Firebase oturumu bulunamadı.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<boolean> {
  if (!auth.currentUser) return false;
  await auth.currentUser.reload();
  return Boolean(auth.currentUser.emailVerified);
}

export async function signOutUser() {
  return signOut(auth);
}
