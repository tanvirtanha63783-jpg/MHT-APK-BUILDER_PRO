// Connects to Firebase Firestore through the Admin SDK. Only this server talks to Firebase;
// the browser never gets the service account key.
const admin = require('firebase-admin');
const config = require('./config');

if (!admin.apps.length) {
  let credential;
  if (config.FIREBASE_SERVICE_ACCOUNT_JSON) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(config.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the whole service account file content on one line.');
    }
    credential = admin.credential.cert(serviceAccount);
  } else if (config.GOOGLE_APPLICATION_CREDENTIALS) {
    credential = admin.credential.applicationDefault();
  } else if (config.isProduction) {
    throw new Error('Set FIREBASE_SERVICE_ACCOUNT_JSON in the environment variables (Render or docker .env).');
  } else {
    console.warn('[db] No Firebase credentials set. Database calls will fail until FIREBASE_SERVICE_ACCOUNT_JSON is set.');
    credential = admin.credential.applicationDefault();
  }
  admin.initializeApp({ credential, projectId: config.FIREBASE_PROJECT_ID });
}

const db = admin.firestore();
db.settings({ ignoreUndefinedProperties: true });

module.exports = { db, admin };
