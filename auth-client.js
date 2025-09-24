/* Client-side Firebase Auth helpers */
(function(){
  if (typeof firebase === 'undefined') {
    console.error('Firebase SDK not loaded on page');
    return;
  }
  if (!window.FIREBASE_CONFIG) {
    console.error('FIREBASE_CONFIG missing. Edit firebase-client-config.js');
    return;
  }

  // Initialize Firebase app once
  try {
    if (!firebase.apps || firebase.apps.length === 0) {
      firebase.initializeApp(window.FIREBASE_CONFIG);
    }
  } catch (e) {
    console.warn('Firebase init warning:', e.message);
  }

  const auth = firebase.auth();

  async function getIdToken(forceRefresh=false){
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken(forceRefresh);
  }

  async function authFetch(input, init={}){
    const token = await getIdToken();
    if (!token) throw new Error('Not authenticated');
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  }

  async function requireAuth(){
    return new Promise((resolve, reject)=>{
      const unsub = auth.onAuthStateChanged(async (user)=>{
        if (user) {
          try {
            const idTokenResult = await user.getIdTokenResult();
            if (!idTokenResult.claims || idTokenResult.claims.admin !== true) {
              console.warn('Signed in but not admin; redirecting to /login');
              window.location.href = '/login';
              reject(new Error('Not admin'));
            } else {
              resolve(user);
            }
          } catch (e) {
            console.error('Token check failed:', e);
            window.location.href = '/login';
            reject(e);
          } finally { unsub(); }
        } else {
          window.location.href = '/login';
          unsub();
          reject(new Error('Not signed in'));
        }
      });
    });
  }

  async function logout(){
    await auth.signOut();
    window.location.href = '/login';
  }

  window.AuthClient = { auth, authFetch, requireAuth, logout };
})();
