import React, { useState, useEffect } from 'react';
import { auth, db, storage } from './firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import './index.css';

const defaultActivities = [
  { id: 'a1', name: 'Morning Routine', color: '#fcd34d' },
  { id: 'a2', name: 'Breakfast', color: '#fdba74' },
  { id: 'a3', name: 'Lunch', color: '#6ee7b7' },
  { id: 'a4', name: 'Workout', color: '#c4b5fd' },
  { id: 'a5', name: 'Me Time', color: '#fbcfe8' },
];

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 6 AM to 10 PM
const TOTAL_POSSIBLE_HOURS = DAYS.length * HOURS.length;

function App() {
  const [user, setUser] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  
  // Login States
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  // App States
  const [activeTab, setActiveTab] = useState('dashboard');
  const [courses, setCourses] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [isDataLoaded, setIsDataLoaded] = useState(false);

  // Form states
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskCourse, setNewTaskCourse] = useState('');
  const [newTaskHours, setNewTaskHours] = useState('');
  const [newTaskDate, setNewTaskDate] = useState('');
  const [newCourseName, setNewCourseName] = useState('');

  // Upload States
  const [uploadingCourseId, setUploadingCourseId] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFile, setUploadFile] = useState(null);

  // PWA Install State
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    });
  }, []);

  const handleInstallApp = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(() => setDeferredPrompt(null));
    }
  };

  // 1. AUTHENTICATION LISTENER
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoadingAuth(false);
      if (!currentUser) {
        setCourses([]); setTasks([]); setScheduleBlocks([]); setIsDataLoaded(false);
      }
    });
    return unsubscribe;
  }, []);

  // 2. FIRESTORE SYNC LISTENER
  useEffect(() => {
    if (!user) return;
    const docRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setCourses(data.courses || []);
        setTasks(data.tasks || []);
        setScheduleBlocks(data.scheduleBlocks || []);
      } else {
        // Initialize empty doc if new user
        setDoc(docRef, { courses: [], tasks: [], scheduleBlocks: [] });
      }
      setIsDataLoaded(true);
    });
    return unsubscribe;
  }, [user]);

  // 3. FIRESTORE WRITE HELPER
  const saveToCloud = async (newCourses, newTasks, newSchedule) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        courses: newCourses || courses,
        tasks: newTasks || tasks,
        scheduleBlocks: newSchedule || scheduleBlocks
      }, { merge: true });
    } catch (e) {
      console.error("Error saving:", e);
    }
  };

  // Auth Functions
  const handleLogin = async (e) => {
    e.preventDefault(); setAuthError('');
    try { await signInWithEmailAndPassword(auth, email, password); }
    catch (err) { setAuthError(err.message); }
  };

  const handleSignup = async (e) => {
    e.preventDefault(); setAuthError('');
    try { await createUserWithEmailAndPassword(auth, email, password); }
    catch (err) { setAuthError(err.message); }
  };

  const handleGoogleLogin = async (e) => {
    e.preventDefault(); setAuthError('');
    const provider = new GoogleAuthProvider();
    try { await signInWithPopup(auth, provider); }
    catch (err) { setAuthError(err.message); }
  };

  const handleLogout = () => { signOut(auth); };

  // App Logic
  const addTask = (e) => {
    e.preventDefault();
    if (!newTaskName) return;
    const newTask = { id: Date.now(), name: newTaskName, courseId: parseInt(newTaskCourse) || null, dueDate: newTaskDate || new Date().toISOString().split('T')[0], priority: 'medium', status: 'todo', estimatedHours: parseInt(newTaskHours) || 1 };
    const newTasks = [...tasks, newTask];
    setTasks(newTasks);
    saveToCloud(null, newTasks, null);
    setNewTaskName(''); setNewTaskHours('');
  };

  const addCourse = (e) => {
    e.preventDefault();
    if (!newCourseName) return;
    const colors = ['#93c5fd', '#fca5a5', '#fcd34d', '#6ee7b7', '#c4b5fd', '#fbcfe8'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];
    const newCourse = { id: Date.now(), name: newCourseName, credits: 0, professor: '', materials: [], color: randomColor };
    const newCourses = [...courses, newCourse];
    setCourses(newCourses);
    saveToCloud(newCourses, null, null);
    setNewCourseName('');
  };

  const toggleTaskStatus = (taskId) => {
    const newTasks = tasks.map(t => t.id === taskId ? { ...t, status: t.status === 'done' ? 'todo' : 'done' } : t);
    setTasks(newTasks);
    saveToCloud(null, newTasks, null);
  };

  const getCourseName = (id) => {
    const course = courses.find(c => c.id === id);
    return course ? course.name : '-';
  };

  // REAL PDF UPLOAD LOGIC
  const handleFileUpload = (e, courseId) => {
    e.preventDefault();
    if (!uploadFile) return;

    setUploadingCourseId(courseId);
    const fileRef = ref(storage, `materials/${user.uid}/${courseId}/${Date.now()}_${uploadFile.name}`);
    const uploadTask = uploadBytesResumable(fileRef, uploadFile);

    uploadTask.on('state_changed', 
      (snapshot) => {
        const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
        setUploadProgress(progress);
      }, 
      (error) => {
        console.error("Upload error:", error);
        setUploadingCourseId(null);
      }, 
      async () => {
        const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
        const updatedCourses = courses.map(c => {
          if(c.id === courseId) {
            const newMats = c.materials ? [...c.materials] : [];
            newMats.push({ id: Date.now(), name: uploadFile.name, link: downloadURL });
            return { ...c, materials: newMats };
          }
          return c;
        });
        setCourses(updatedCourses);
        saveToCloud(updatedCourses, null, null);
        setUploadingCourseId(null);
        setUploadFile(null);
        setUploadProgress(0);
      }
    );
  };

  // Drag and Drop
  const handleDragStart = (e, item, type) => {
    e.dataTransfer.setData('application/json', JSON.stringify({ ...item, type }));
    e.dataTransfer.effectAllowed = 'copy';
  };
  const handleDragOver = (e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); };
  const handleDragLeave = (e) => { e.currentTarget.classList.remove('drag-over'); };
  const handleDrop = (e, day, hour) => {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-over');
    try {
      const data = JSON.parse(e.dataTransfer.getData('application/json'));
      let newSchedule = [...scheduleBlocks];
      const existingBlock = scheduleBlocks.find(b => b.day === day && b.startHour === hour);
      if (existingBlock) {
        newSchedule = scheduleBlocks.map(b => b.id === existingBlock.id ? { ...b, refId: data.id, name: data.name, type: data.type, color: data.color } : b);
      } else {
        newSchedule.push({ id: Date.now(), day, startHour: hour, refId: data.id, name: data.name, type: data.type, color: data.color });
      }
      setScheduleBlocks(newSchedule);
      saveToCloud(null, null, newSchedule);
    } catch(err) { console.error(err); }
  };
  const removeScheduleBlock = (id) => { 
    const newSchedule = scheduleBlocks.filter(b => b.id !== id);
    setScheduleBlocks(newSchedule); 
    saveToCloud(null, null, newSchedule);
  };

  const formatHour = (h) => {
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hr = h > 12 ? h - 12 : h;
    return `${hr} ${ampm}`;
  };

  // --- STUDY CUSHION ALGORITHM ---
  const totalFreeHours = TOTAL_POSSIBLE_HOURS - scheduleBlocks.length;
  const totalNeededHours = tasks.filter(t => t.status !== 'done').reduce((acc, t) => acc + (t.estimatedHours || 0), 0);
  const cushionHours = totalFreeHours - totalNeededHours;
  
  let cushionStatus = 'success';
  let cushionColor = 'var(--success)';
  if (cushionHours < 0) { cushionStatus = 'danger'; cushionColor = 'var(--danger)'; }
  else if (cushionHours < 10) { cushionStatus = 'warning'; cushionColor = 'var(--warning)'; }

  const fillPercentage = Math.min((totalNeededHours / totalFreeHours) * 100, 100) || 0;

  const CushionWidget = () => (
    <div className="cushion-widget glass-panel">
      <h3 style={{color: 'var(--text-secondary)', marginBottom: '0.5rem', fontSize: '1rem'}}>The Study Cushion™</h3>
      <div style={{display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', marginBottom: '0.5rem'}}>
        <span>Available Time: <b>{totalFreeHours}h</b></span>
        <span>Needed Time: <b>{totalNeededHours}h</b></span>
      </div>
      <div className="progress-container">
        <div className="progress-bar" style={{ width: `${fillPercentage}%`, background: cushionColor }}></div>
      </div>
      <h2 style={{color: cushionColor, marginTop: '0.5rem'}}>
        {cushionHours >= 0 ? `+${cushionHours}h Cushion` : `${cushionHours}h Overloaded!`}
      </h2>
      <p style={{fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.5rem'}}>
        {cushionHours < 0 ? "You don't have enough time! Drop some tasks." : "You are on track. Relax!"}
      </p>
    </div>
  );

  if (loadingAuth) return <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'white'}}>Loading App...</div>;

  if (!user) {
    return (
      <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-color)'}}>
        <div className="glass-panel" style={{padding: '2rem', width: '100%', maxWidth: '400px'}}>
          <h1 style={{textAlign: 'center', marginBottom: '1.5rem'}}>🎓 StudySync Pro</h1>
          <h3 style={{textAlign: 'center', marginBottom: '1rem', color: 'var(--text-secondary)'}}>Login or Create Account</h3>
          {authError && <p style={{color: 'var(--danger)', marginBottom: '1rem', fontSize: '0.9rem', textAlign: 'center'}}>{authError}</p>}
          <form style={{display: 'flex', flexDirection: 'column', gap: '1rem'}}>
            <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required style={{padding: '0.8rem', borderRadius: '8px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'white'}} />
            <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} required style={{padding: '0.8rem', borderRadius: '8px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'white'}} />
            <div style={{display: 'flex', gap: '1rem', marginTop: '0.5rem'}}>
              <button onClick={handleLogin} className="btn-primary" style={{flex: 1}}>Login</button>
              <button onClick={handleSignup} className="btn-secondary" style={{flex: 1}}>Sign Up</button>
            </div>
            <div style={{textAlign: 'center', margin: '0.5rem 0', color: 'rgba(255,255,255,0.5)'}}>or</div>
            <button onClick={handleGoogleLogin} className="btn-secondary" style={{width: '100%', background: 'white', color: 'black', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px'}}>
              <svg width="18" height="18" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
              Sign in with Google
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!isDataLoaded) return <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'white'}}>Loading Your Data from Cloud...</div>;

  return (
    <div className="app-container glass-panel">
      <div className="sidebar">
        <div className="logo" style={{fontSize: '1.5rem', marginBottom: '1rem'}}>🎓 StudySync Pro</div>
        <p style={{fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '2rem', wordBreak: 'break-all'}}>{user.email}</p>
        <div className="nav-links">
          <button className={`nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>📊 Dashboard</button>
          <button className={`nav-btn ${activeTab === 'schedule' ? 'active' : ''}`} onClick={() => setActiveTab('schedule')}>📅 Schedule</button>
          <button className={`nav-btn ${activeTab === 'courses' ? 'active' : ''}`} onClick={() => setActiveTab('courses')}>📁 Courses & Files</button>
          <button className={`nav-btn ${activeTab === 'tasks' ? 'active' : ''}`} onClick={() => setActiveTab('tasks')}>📚 The Pile</button>
        </div>
        
        {deferredPrompt && (
          <button onClick={handleInstallApp} style={{marginTop: '1rem', padding: '1rem', background: 'var(--success)', border: 'none', borderRadius: '12px', color: 'white', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 4px 15px rgba(0,0,0,0.3)', animation: 'popIn 0.5s'}}>
            ⬇️ Install Desktop App
          </button>
        )}

        <button className="btn-secondary" style={{marginTop: 'auto'}} onClick={handleLogout}>Log Out</button>
      </div>

      <div className="main-content">
        
        {activeTab === 'dashboard' && (
          <div style={{animation: 'fadeIn 0.5s ease-out'}}>
            <div className="header">
              <h1>Welcome back! 👋</h1>
            </div>
            <div className="dashboard-grid">
              <div className="card"><CushionWidget /></div>
              <div className="card">
                <h3>Pending Tasks</h3>
                <h1 style={{fontSize: '3.5rem', color: 'var(--accent-color)'}}>{tasks.filter(t => t.status !== 'done').length}</h1>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'schedule' && (
          <div style={{animation: 'fadeIn 0.5s ease-out', height: '100%', display: 'flex', flexDirection: 'column'}}>
            <div className="header" style={{marginBottom: '1rem'}}>
              <h1>📅 Schedule Builder</h1>
              <p>Plan your perfect week.</p>
            </div>
            
            <div className="schedule-container">
              <div className="draggable-panel glass-panel">
                <CushionWidget />
                <h3 style={{fontSize: '1.1rem', margin: '1rem 0 0.5rem'}}>Courses</h3>
                {courses.map(c => (
                  <div key={c.id} className="draggable-item" draggable onDragStart={(e) => handleDragStart(e, c, 'course')} style={{ borderLeft: `4px solid ${c.color}` }}>{c.name}</div>
                ))}
                <h3 style={{fontSize: '1.1rem', margin: '1rem 0 0.5rem'}}>Activities</h3>
                {defaultActivities.map(a => (
                  <div key={a.id} className="draggable-item" draggable onDragStart={(e) => handleDragStart(e, a, 'activity')} style={{ borderLeft: `4px solid ${a.color}` }}>{a.name}</div>
                ))}
              </div>

              <div className="calendar-grid glass-panel">
                <div className="grid-header">Time</div>
                {DAYS.map(day => <div key={day} className="grid-header">{day}</div>)}
                {HOURS.map(hour => (
                  <React.Fragment key={`hr-${hour}`}>
                    <div className="time-label">{formatHour(hour)}</div>
                    {DAYS.map(day => {
                      const block = scheduleBlocks.find(b => b.day === day && b.startHour === hour);
                      return (
                        <div key={`${day}-${hour}`} className="grid-cell" onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={(e) => handleDrop(e, day, hour)}>
                          {block && (
                            <div className="scheduled-block" style={{background: block.color || '#e2e8f0'}}>
                              <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{block.name}</span>
                              <button onClick={() => removeScheduleBlock(block.id)}>×</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'courses' && (
          <div style={{animation: 'fadeIn 0.5s ease-out'}}>
            <div className="header">
              <h1>📁 Cloud Courses & Files</h1>
              <p>Upload real PDFs directly to Google Cloud.</p>
            </div>
            <form className="input-group" onSubmit={addCourse}>
              <input type="text" placeholder="New Course Name..." value={newCourseName} onChange={(e) => setNewCourseName(e.target.value)} />
              <button type="submit" className="btn-primary">Add Course</button>
            </form>
            <div className="dashboard-grid">
              {courses.map(course => (
                <div key={course.id} className="card" style={{borderTop: `4px solid ${course.color || 'var(--accent-color)'}`}}>
                  <h3>{course.name}</h3>
                  <div style={{marginTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1rem'}}>
                    <h4 style={{fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.5rem'}}>Study Materials (Cloud)</h4>
                    <div className="file-list">
                      {(course.materials || []).map(mat => (
                        <div key={mat.id} className="file-item">
                          <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%'}}>📄 {mat.name}</span>
                          <a href={mat.link} target="_blank" rel="noreferrer" style={{color: 'var(--accent-color)'}}>View PDF</a>
                        </div>
                      ))}
                    </div>
                    {uploadingCourseId === course.id ? (
                      <div className="upload-box" style={{textAlign: 'center'}}>
                        <p style={{marginBottom: '0.5rem'}}>Uploading... {Math.round(uploadProgress)}%</p>
                        <div className="progress-container" style={{margin: '0'}}><div className="progress-bar" style={{width: `${uploadProgress}%`, background: 'var(--success)'}}></div></div>
                      </div>
                    ) : (
                      <form className="upload-box" onSubmit={(e) => handleFileUpload(e, course.id)}>
                        <input type="file" accept=".pdf,.doc,.docx" onChange={(e) => setUploadFile(e.target.files[0])} style={{width: '100%', marginBottom: '0.5rem', color: 'white'}} required/>
                        <button type="submit" className="btn-secondary" style={{width: '100%', background: 'var(--accent-color)'}}>Upload to Cloud</button>
                      </form>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'tasks' && (
          <div style={{animation: 'fadeIn 0.5s ease-out'}}>
            <div className="header">
              <h1>📚 The Pile (Tasks)</h1>
            </div>
            
            <form className="input-group" onSubmit={addTask}>
              <input type="text" placeholder="Task Name..." value={newTaskName} onChange={(e) => setNewTaskName(e.target.value)} style={{flex: 1}} required/>
              <input type="number" placeholder="Est. Hours" value={newTaskHours} onChange={(e) => setNewTaskHours(e.target.value)} style={{width: '100px'}} required/>
              <select value={newTaskCourse} onChange={(e) => setNewTaskCourse(e.target.value)} required>
                <option value="">Course</option>
                {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="date" value={newTaskDate} onChange={(e) => setNewTaskDate(e.target.value)} required/>
              <button type="submit" className="btn-primary">Add</button>
            </form>

            <div className="card glass-panel">
              <table className="task-list">
                <thead><tr><th>Status</th><th>Task</th><th>Course</th><th>Est. Time</th><th>Due Date</th></tr></thead>
                <tbody>
                  {[...tasks].sort((a,b) => new Date(a.dueDate) - new Date(b.dueDate)).map(task => (
                    <tr key={task.id}>
                      <td><input type="checkbox" checked={task.status === 'done'} onChange={() => toggleTaskStatus(task.id)} style={{cursor: 'pointer'}} /></td>
                      <td style={{ textDecoration: task.status === 'done' ? 'line-through' : 'none' }}>{task.name}</td>
                      <td>{getCourseName(task.courseId)}</td>
                      <td><span className="badge low">{task.estimatedHours}h</span></td>
                      <td>{task.dueDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
