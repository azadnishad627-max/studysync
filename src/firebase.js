import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyA47FAJqJXitTzTHVixdCPrtaoiZVPKfGo",
  authDomain: "studysyncapp-d121a.firebaseapp.com",
  projectId: "studysyncapp-d121a",
  storageBucket: "studysyncapp-d121a.firebasestorage.app",
  messagingSenderId: "785558961361",
  appId: "1:785558961361:web:070a8d55c6402dc2aad9f0",
  measurementId: "G-BPTY3L39E9"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Services
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
