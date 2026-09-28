// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getFunctions } from "firebase/functions";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDy2bpHvn3FBeJxJVjxL5gtQ0hEFVMtqXk",
  authDomain: "my-monthly-planner-ab3ab.firebaseapp.com",
  projectId: "my-monthly-planner-ab3ab",
  storageBucket: "my-monthly-planner-ab3ab.firebasestorage.app",
  messagingSenderId: "187056949459",
  appId: "1:187056949459:web:f04d1f97e7a54b81396c26",
  measurementId: "G-30HP0QM7W6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});
export const auth = getAuth(app);
export const functions = getFunctions(app);