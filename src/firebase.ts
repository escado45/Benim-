import { deleteApp, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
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
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';
import { formatFirebaseAuthError } from './utils/firebaseErrorMapper';

export const ACTIVE_FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const ACTIVE_FIRESTORE_DB_ID = firebaseConfig.firestoreDatabaseId;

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
export const storage = getStorage(app);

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
  return formatFirebaseAuthError(error, ACTIVE_FIREBASE_PROJECT_ID);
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

export function hasCurrentUserPasswordProvider(): boolean {
  const currentUser = auth.currentUser;
  if (!currentUser) return false;
  return currentUser.providerData.some((p) => p.providerId === 'password');
}

export async function updateCurrentUserPassword(
  newPassword: string,
  currentPassword?: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Aktif Firebase oturumu bulunamadı.');
  }

  const hasPassword = hasCurrentUserPasswordProvider();
  if (!hasPassword && currentUser.email) {
    // Account was created via Google Sign-In and has no password yet:
    // link Email/Password directly to the SAME UID so APK login works with zero data loss!
    const cred = EmailAuthProvider.credential(currentUser.email, newPassword);
    try {
      await linkWithCredential(currentUser, cred);
      return;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/requires-recent-login') {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ login_hint: currentUser.email });
        await reauthenticateWithPopup(currentUser, provider);
        await linkWithCredential(currentUser, cred);
        return;
      }
      if (code !== 'auth/provider-already-linked') {
        throw err;
      }
    }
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
): Promise<{ uid: string; email: string; recoveredExistingAuth: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  const secondaryAppName = `dealer-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    try {
      const credential = await createUserWithEmailAndPassword(
        secondaryAuth,
        cleanEmail,
        temporaryPassword
      );
      return {
        uid: credential.user.uid,
        email: (credential.user.email ?? cleanEmail).trim().toLowerCase(),
        recoveredExistingAuth: false,
      };
    } catch (createErr) {
      const code =
        typeof createErr === 'object' && createErr !== null && 'code' in createErr
          ? String((createErr as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/email-already-in-use') {
        try {
          const existingCred = await signInWithEmailAndPassword(
            secondaryAuth,
            cleanEmail,
            temporaryPassword
          );
          return {
            uid: existingCred.user.uid,
            email: (existingCred.user.email ?? cleanEmail).trim().toLowerCase(),
            recoveredExistingAuth: true,
          };
        } catch {
          throw new Error(
            'Bu e-posta adresi Firebase üzerinde daha önce oluşturulmuş. "Silinmiş Bayiler" sekmesinden Tekrar Aktif Et ile geri alabilir veya bayinin önceki şifresini girerek hesabı yeniden bağlayabilirsiniz.'
          );
        }
      }
      throw createErr;
    }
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

/**
 * Directly updates a dealer's REAL Firebase Authentication password using an
 * isolated secondary Firebase App instance so the Super Admin's primary session
 * is NEVER signed out or interrupted.
 */
export async function changeFirebaseDealerPassword(
  email: string,
  currentPassword: string,
  newPassword: string
): Promise<{ uid: string; email: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCurrent = currentPassword.trim();
  const cleanNew = newPassword.trim();
  const secondaryAppName = `dealer-pwd-updater-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    let credential;
    try {
      credential = await signInWithEmailAndPassword(secondaryAuth, cleanEmail, cleanCurrent);
    } catch (signInErr) {
      const code =
        typeof signInErr === 'object' && signInErr !== null && 'code' in signInErr
          ? String((signInErr as { code?: unknown }).code ?? '')
          : '';
      if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        throw new Error(
          'Girilen mevcut şifre bayinin Firebase hesabıyla eşleşmedi. Bayinin güncel şifresini kontrol edin veya "E-posta ile Sıfırla" seçeneğini kullanın.'
        );
      }
      if (code === 'auth/user-not-found') {
        throw new Error(
          'Bu e-posta adresine bağlı Firebase Authentication hesabı bulunamadı.'
        );
      }
      throw signInErr;
    }

    await updatePassword(credential.user, cleanNew);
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
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true);
    return true;
  }
  return false;
}

export async function signOutUser() {
  return signOut(auth);
}
