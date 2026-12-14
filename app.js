// =====================================================
// FORSA - Main Application
// Employer Gate Fix + Workers Directory + Applicants Nav + Square Cards + Chat Block
// =====================================================

const appState = {
  currentUser: null,
  jobs: [],
  workers: [],
  allUsers: [],
  applications: [],
  workerApplications: [],
  employerApplications: [],
  activeChatAppId: null,
  chatUnsubscribe: null,
  chatDocUnsubscribe: null,
  jobsUnsubscribe: null,
  appsUnsubscribe: null,
  usersUnsubscribe: null,
  selectedApplicantsJobId: null,
  selectedPlanKey: null,
  selectedPlanTitle: null,
  selectedPlanPrice: null
};

const PAYMENT_CONFIG = {
  vodafoneCashNumber: '01069437302',
  whatsappPhone: '201069437302'
};

const PLANS_CATALOG = {
  basic: {
    key: 'basic',
    title: 'الباقة الأساسية',
    priceLabel: 'مجانية'
  },
  pro: {
    key: 'pro',
    title: 'باقة الأعمال المميزة Pro',
    priceLabel: '299 ج.م / شهر'
  },
  enterprise: {
    key: 'enterprise',
    title: 'باقة الشركات والمنشآت',
    priceLabel: '799 ج.م / شهر'
  }
};

let currentAuthMode = 'login';
let pendingEmployerOtp = null;
let pendingEmployerUid = null;
let settingsTempAvatar = null;
let isRegisteringAccount = false;

const firebaseConfig = {
  apiKey: "AIzaSyC_WYpVu592_7jFcuFDwE188307Bg42c1k",
  authDomain: "forsa-platform-98c57.firebaseapp.com",
  projectId: "forsa-platform-98c57",
  storageBucket: "forsa-platform-98c57.firebasestorage.app",
  messagingSenderId: "898658953372",
  appId: "1:898658953372:web:6eaa58b92fae0349a12559",
  measurementId: "G-MP5VX988LB"
};

let firebaseApp = null;
let auth = null;
let db = null;
let firebaseAuthFns = null;
let firestoreFns = null;
let firebaseReady = false;
let authObserverStarted = false;

// =====================================================
// Formatting & Visual Helpers
// =====================================================

function formatFirestoreDate(ts) {
  if (!ts) return 'اليوم';
  try {
    let date;
    if (typeof ts.toDate === 'function') {
      date = ts.toDate();
    } else if (typeof ts.seconds === 'number') {
      date = new Date(ts.seconds * 1000);
    } else {
      date = new Date(ts);
    }
    if (Number.isNaN(date.getTime())) return 'غير محدد';
    return date.toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  } catch (_) {
    return 'غير محدد';
  }
}

function getCategoryIcon(category) {
  const map = {
    'سباكة': 'fa-wrench',
    'كهرباء': 'fa-bolt',
    'نقاشة': 'fa-paint-roller',
    'حدادة': 'fa-helmet-safety',
    'نجارة': 'fa-hammer',
    'تكييف': 'fa-snowflake',
    'سيراميك': 'fa-layer-group',
    'دليفري': 'fa-truck-fast',
    'أمن': 'fa-shield-halved',
    'نظافة': 'fa-broom',
    'بوفيه': 'fa-mug-hot',
    'عمال مصانع': 'fa-industry'
  };
  return map[category] || 'fa-briefcase';
}

function isWorkerChatBlocked(employerUid, workerUid) {
  if (!employerUid || !workerUid) return false;
  return appState.applications.some(
    a => a.employerUid === employerUid && a.workerUid === workerUid && a.chatBlocked === true
  );
}

// =====================================================
// Image Compression Helper (Base64 for Firestore)
// =====================================================

function compressImageToDataURL(file, maxWidth = 720, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function handleFilePreview(input, labelId, previewImgId) {
  const file = input.files?.[0];
  const labelEl = document.getElementById(labelId);
  const imgEl = document.getElementById(previewImgId);

  if (!file) return;
  if (labelEl) labelEl.textContent = file.name;

  if (imgEl) {
    const reader = new FileReader();
    reader.onload = (e) => {
      imgEl.src = e.target.result;
      imgEl.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  }
}

// =====================================================
// Firebase Initialization & Real-Time Listeners
// =====================================================

async function initializeFirebase() {
  try {
    const appSdk = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
    firebaseAuthFns = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
    firestoreFns = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js');

    const apps = appSdk.getApps();
    firebaseApp = apps.length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig);
    auth = firebaseAuthFns.getAuth(firebaseApp);
    db = firestoreFns.getFirestore(firebaseApp);

    firebaseReady = true;
    startAuthObserver();
    startRealtimeCollections();
    await loadPublicData();
  } catch (error) {
    console.error('Firebase initialization error:', error);
    showToast('تعذر الاتصال بقاعدة البيانات.');
  }
}

function startRealtimeCollections() {
  if (!db || !firestoreFns) return;

  if (!appState.jobsUnsubscribe) {
    appState.jobsUnsubscribe = firestoreFns.onSnapshot(
      firestoreFns.collection(db, 'jobs'),
      (snapshot) => {
        const rawJobs = snapshot.docs
          .map(doc => ({ id: doc.id, ...doc.data() }))
          .filter(job => job.status !== 'deleted' && job.status !== 'closed');

        appState.jobs = rawJobs.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
        renderHomeJobs();
        renderAllJobs();
        renderWorkersDirectory();

        if (appState.currentUser?.role === 'worker') {
          renderWorkerDashboardFeed();
        }
        if (appState.currentUser?.role === 'employer') {
          renderEmployerJobsList();
          renderEmployersPortalView();
          renderApplicantsPage();
        }
      },
      (err) => console.error('Jobs snapshot error:', err)
    );
  }

  if (!appState.usersUnsubscribe) {
    appState.usersUnsubscribe = firestoreFns.onSnapshot(
      firestoreFns.collection(db, 'users'),
      (snapshot) => {
        appState.allUsers = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }));
        appState.workers = appState.allUsers.filter(u => u.role === 'worker');

        if (appState.currentUser && appState.allUsers.some(u => u.uid === appState.currentUser.uid)) {
          const freshMe = appState.allUsers.find(u => u.uid === appState.currentUser.uid);
          appState.currentUser = { ...appState.currentUser, ...freshMe };
          applyRoleNavbarVisibility();
          updateHeaderForLoggedUser();
        }

        renderWorkersDirectory();
        if (appState.currentUser?.role === 'employer') {
          renderEmployersPortalView();
          renderApplicantsPage();
        }
      },
      (err) => console.error('Users snapshot error:', err)
    );
  }

  if (!appState.appsUnsubscribe) {
    appState.appsUnsubscribe = firestoreFns.onSnapshot(
      firestoreFns.collection(db, 'applications'),
      (snapshot) => {
        appState.applications = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        syncUserApplicationsState();
      },
      (err) => console.error('Applications snapshot error:', err)
    );
  }
}

function syncUserApplicationsState() {
  const user = appState.currentUser;
  if (!user) {
    appState.workerApplications = [];
    appState.employerApplications = [];
    return;
  }

  if (user.role === 'worker') {
    appState.workerApplications = appState.applications.filter(a => a.workerUid === user.uid);
    renderWorkerApplications();
  } else if (user.role === 'employer') {
    appState.employerApplications = appState.applications.filter(a => a.employerUid === user.uid);
    renderEmployerJobsList();
    renderEmployersPortalView();
    renderApplicantsPage();
    renderWorkersDirectory();
  }
}

// =====================================================
// Authentication Observer
// =====================================================

function startAuthObserver() {
  if (!auth || authObserverStarted) return;
  authObserverStarted = true;

  firebaseAuthFns.onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      appState.currentUser = null;
      appState.selectedApplicantsJobId = null;
      applyRoleNavbarVisibility();
      updateHeaderForLoggedUser();
      renderEmployersPortalView();
      return;
    }

    try {
      const userRef = firestoreFns.doc(db, 'users', firebaseUser.uid);
      const userSnap = await firestoreFns.getDoc(userRef);

      if (!userSnap.exists()) {
        if (isRegisteringAccount) return;
        const profile = {
          uid: firebaseUser.uid,
          name: firebaseUser.displayName || firebaseUser.email.split('@')[0],
          email: firebaseUser.email,
          role: 'worker',
          phone: '',
          avatarUrl: '',
          location: '',
          createdAt: firestoreFns.serverTimestamp()
        };
        await firestoreFns.setDoc(userRef, profile);
        appState.currentUser = profile;
      } else {
        const data = userSnap.data();
        appState.currentUser = {
          uid: firebaseUser.uid,
          name: data.name || firebaseUser.displayName || 'مستخدم',
          email: firebaseUser.email,
          role: data.role || 'worker',
          phone: data.phone || '',
          craft: data.craft || '',
          city: data.city || data.location || '',
          location: data.location || data.city || '',
          bio: data.bio || '',
          businessName: data.businessName || '',
          avatarUrl: data.avatarUrl || '',
          placeImageUrl: data.placeImageUrl || '',
          idCardImageUrl: data.idCardImageUrl || '',
          verified: data.verified || false,
          plan: data.plan || 'basic',
          requestedPlan: data.requestedPlan || null,
          planStatus: data.planStatus || 'active',
          paymentTxRef: data.paymentTxRef || ''
        };
      }

      applyRoleNavbarVisibility();
      updateHeaderForLoggedUser();
      syncUserApplicationsState();
      renderEmployersPortalView();
      await loadPublicData();
    } catch (error) {
      console.error('Auth observer error:', error);
    }
  });
}

// =====================================================
// Page Initialization & OTP Box Auto-Focus
// =====================================================

document.addEventListener('DOMContentLoaded', async () => {
  applyRoleNavbarVisibility();
  renderHomeJobs();
  renderAllJobs();
  renderWorkersDirectory();
  renderEmployersPortalView();
  setupOtpInputsBehavior();

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.settings-dropdown-wrap')) {
      closeSettingsDropdown();
    }
  });

  await initializeFirebase();
});

function setupOtpInputsBehavior() {
  const boxes = document.querySelectorAll('.otp-box');
  boxes.forEach((box, idx) => {
    box.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/[^0-9]/g, '');
      if (e.target.value && idx < boxes.length - 1) {
        boxes[idx + 1].focus();
      }
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1].focus();
      }
    });
  });
}

// =====================================================
// Navigation, Role Navbar & Settings Dropdown
// =====================================================

function applyRoleNavbarVisibility() {
  const user = appState.currentUser;
  const navLinks = document.querySelectorAll('.main-nav .nav-link');

  navLinks.forEach(btn => {
    const page = btn.dataset.page;

    if (!user) {
      // الباقات والمقدمون لا يظهران للزوار (لصاحب العمل فقط)
      if (['business', 'plans', 'applicants'].includes(page)) {
        btn.classList.add('hidden');
      } else {
        btn.classList.remove('hidden');
      }
      return;
    }

    if (user.role === 'worker') {
      // لو مسجل كعامل: إخفاء الباقات والعمال وأصحاب العمل والمقدمون تماماً
      if (['business', 'plans', 'workers', 'employers', 'applicants'].includes(page)) {
        btn.classList.add('hidden');
      } else {
        btn.classList.remove('hidden');
      }
    } else if (user.role === 'employer') {
      // لو مسجل كصاحب عمل: يظهر له كل شيء بما في ذلك الباقات والمقدمون والعمال
      btn.classList.remove('hidden');
    }
  });

  const workersRegisterCta = document.getElementById('workersRegisterCta');
  if (workersRegisterCta) {
    if (user?.role === 'employer') {
      workersRegisterCta.classList.add('hidden');
    } else {
      workersRegisterCta.classList.remove('hidden');
    }
  }
}

function navigateTo(pageId) {
  const user = appState.currentUser;

  if (['business', 'applicants'].includes(pageId) && user?.role !== 'employer') {
    showToast('هذه الصفحة متاحة لحساب صاحب العمل فقط.');
    return;
  }

  if (pageId === 'employers') {
    renderEmployersPortalView();
  } else if (pageId === 'workers') {
    renderWorkersDirectory();
  } else if (pageId === 'applicants') {
    appState.selectedApplicantsJobId = null;
    renderApplicantsPage();
  }

  document.querySelectorAll('.page-section').forEach(section => {
    section.classList.remove('active');
  });

  const target = document.getElementById(`page-${pageId}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-link').forEach(button => {
    button.classList.toggle('active', button.dataset.page === pageId);
  });

  document.getElementById('mainNav')?.classList.remove('open');
  closeSettingsDropdown();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleMobileNav() {
  document.getElementById('mainNav')?.classList.toggle('open');
}

function toggleSettingsDropdown(e) {
  e.stopPropagation();
  document.getElementById('settingsDropdown')?.classList.toggle('hidden');
}

function closeSettingsDropdown() {
  document.getElementById('settingsDropdown')?.classList.add('hidden');
}

// =====================================================
// Account Settings Modal (Avatar, Location, Phone, Name)
// =====================================================

function openSettingsModal() {
  closeSettingsDropdown();
  const user = appState.currentUser;
  if (!user) return;

  settingsTempAvatar = user.avatarUrl || '';
  const preview = document.getElementById('settingsAvatarPreview');
  if (preview) {
    preview.src = settingsTempAvatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=0d5bb8&color=fff`;
  }

  document.getElementById('settingsNameInput').value = user.name || '';
  document.getElementById('settingsLocationInput').value = user.location || user.city || '';

  const phoneInput = document.getElementById('settingsPhoneInput');
  if (phoneInput) phoneInput.value = user.phone || '';

  const craftRow = document.getElementById('settingsCraftRow');
  const bizRow = document.getElementById('settingsBusinessRow');

  if (user.role === 'worker') {
    if (craftRow) craftRow.style.display = 'flex';
    if (bizRow) bizRow.style.display = 'none';
    document.getElementById('settingsCraftInput').value = user.craft || '';
  } else {
    if (craftRow) craftRow.style.display = 'none';
    if (bizRow) bizRow.style.display = 'flex';
    document.getElementById('settingsBusinessInput').value = user.businessName || '';
  }

  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
}

async function previewSettingsAvatar(input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    settingsTempAvatar = await compressImageToDataURL(file, 320, 0.78);
    document.getElementById('settingsAvatarPreview').src = settingsTempAvatar;
  } catch (err) {
    showToast('تعذر معالجة الصورة المختارة.');
  }
}

async function saveAccountSettings(e) {
  e.preventDefault();
  const user = appState.currentUser;
  if (!user || !db) return;

  const btn = document.getElementById('saveSettingsBtn');
  btn.disabled = true;

  const newName = document.getElementById('settingsNameInput').value.trim();
  const newLocation = document.getElementById('settingsLocationInput').value.trim();
  const newCraft = document.getElementById('settingsCraftInput').value;
  const newBiz = document.getElementById('settingsBusinessInput').value.trim();
  const newPhone = document.getElementById('settingsPhoneInput')?.value.trim() || user.phone || '';

  try {
    const updates = {
      name: newName,
      location: newLocation,
      city: newLocation,
      phone: newPhone,
      avatarUrl: settingsTempAvatar || '',
      updatedAt: firestoreFns.serverTimestamp()
    };

    if (user.role === 'worker') {
      updates.craft = newCraft;
    } else {
      updates.businessName = newBiz;
    }

    await firestoreFns.setDoc(firestoreFns.doc(db, 'users', user.uid), updates, { merge: true });

    if (auth.currentUser) {
      await firebaseAuthFns.updateProfile(auth.currentUser, { displayName: newName });
    }

    Object.assign(appState.currentUser, updates);
    updateHeaderForLoggedUser();
    openRoleDashboard();
    await loadPublicData();

    closeSettingsModal();
    showToast('تم حفظ إعدادات الحساب والملف الشخصي بنجاح.');
  } catch (error) {
    console.error('Save settings error:', error);
    showToast('حدث خطأ أثناء حفظ الإعدادات.');
  } finally {
    btn.disabled = false;
  }
}

// =====================================================
// Load Public & User Data From Firestore
// =====================================================

async function loadPublicData() {
  if (!firebaseReady || !db) return;

  try {
    const jobsSnapshot = await firestoreFns.getDocs(firestoreFns.collection(db, 'jobs'));
    const rawJobs = jobsSnapshot.docs
      .map(doc => ({ id: doc.id, ...doc.data() }))
      .filter(job => job.status !== 'deleted' && job.status !== 'closed');

    appState.jobs = rawJobs.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));

    const usersSnapshot = await firestoreFns.getDocs(firestoreFns.collection(db, 'users'));
    appState.allUsers = usersSnapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }));
    appState.workers = appState.allUsers.filter(u => u.role === 'worker');

    const appsSnapshot = await firestoreFns.getDocs(firestoreFns.collection(db, 'applications'));
    appState.applications = appsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    renderHomeJobs();
    renderAllJobs();
    renderWorkersDirectory();
    renderEmployersPortalView();
    syncUserApplicationsState();

    if (appState.currentUser?.role === 'worker') {
      renderWorkerDashboardFeed();
    }
    if (appState.currentUser?.role === 'employer') {
      renderEmployerJobsList();
      renderApplicantsPage();
    }
  } catch (error) {
    console.error('Loading public data error:', error);
  }
}

// =====================================================
// Jobs Rendering (Square Cards: Image Top, Text Below)
// =====================================================

function createJobCardHTML(job) {
  const jobId = escapeHTML(job.id);
  const featuredClass = job.featured ? 'featured-job-card' : '';
  const dateText = formatFirestoreDate(job.createdAt);

  return `
    <div class="job-item-card ${featuredClass}">
      <div class="card-media-top">
        ${
          job.imageUrl
            ? `<img src="${job.imageUrl}" alt="صورة العمل" class="card-top-img" />`
            : `<div class="card-top-placeholder">
                <i class="fa-solid ${getCategoryIcon(job.category)}"></i>
                <span>${escapeHTML(job.category || 'فرصة عمل')}</span>
              </div>`
        }
        <div class="card-top-badges">
          <span class="badge-new">جديد</span>
          ${job.featured ? `<span class="badge-featured"><i class="fa-solid fa-star"></i> مميزة</span>` : ''}
          ${job.employerVerified ? `<span class="badge-verified"><i class="fa-solid fa-circle-check"></i> موثق</span>` : ''}
        </div>
      </div>

      <div class="card-body-content">
        <h4>${escapeHTML(job.title || '')}</h4>

        <div class="job-meta-list">
          <span><i class="fa-solid fa-layer-group"></i> ${escapeHTML(job.category || '')}</span>
          <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(job.location || '')}</span>
          <span><i class="fa-solid fa-clock"></i> ${escapeHTML(job.workType || '')}</span>
          <span><i class="fa-solid fa-coins"></i> ${escapeHTML(job.pay || '')}</span>
          <span><i class="fa-regular fa-calendar"></i> ${escapeHTML(dateText)}</span>
        </div>

        ${job.desc ? `<p class="card-desc-text">${escapeHTML(job.desc)}</p>` : ''}
      </div>

      <div class="card-footer-actions">
        <button class="btn-primary-solid" onclick="applyToJob('${jobId}')">
          <span>تقديم الآن</span>
          <i class="fa-solid fa-chevron-left"></i>
        </button>
      </div>
    </div>
  `;
}

function renderHomeJobs() {
  const container = document.getElementById('homeJobsContainer');
  if (!container) return;

  if (!appState.jobs.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        <div class="empty-icon"><i class="fa-solid fa-briefcase"></i></div>
        <h4>لا توجد وظائف منشورة حالياً</h4>
        <p>ستظهر الوظائف هنا فور نشرها من أصحاب العمل.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = appState.jobs.slice(0, 6).map(createJobCardHTML).join('');
}

function renderAllJobs(filteredList = null) {
  const container = document.getElementById('allJobsContainer');
  if (!container) return;

  const jobs = filteredList || appState.jobs;
  if (!jobs.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        <div class="empty-icon"><i class="fa-solid fa-folder-open"></i></div>
        <h3>لا توجد وظائف مطابقة حالياً</h3>
        <p>يمكنك تعديل الفلاتر أو العودة لاحقاً لمشاهدة الوظائف الجديدة.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = jobs.map(createJobCardHTML).join('');
}

// =====================================================
// Employer Portal View (#page-employers)
// =====================================================

function renderEmployersPortalView() {
  const pageEl = document.getElementById('page-employers');
  const user = appState.currentUser;
  if (!pageEl) return;

  const guestPromptBoxes = pageEl.querySelectorAll('.employer-guest-cta, [data-employer-guest-only]');
  guestPromptBoxes.forEach(el => {
    if (user?.role === 'employer') {
      el.classList.add('hidden');
    } else {
      el.classList.remove('hidden');
    }
  });

  const wrapEl = pageEl.querySelector('.inner-page-wrap');
  const guestBox = wrapEl?.querySelector(':scope > .empty-state-box');
  let container = document.getElementById('employersContainer');

  if (!container && wrapEl) {
    container = document.createElement('div');
    container.id = 'employersContainer';
    container.className = 'jobs-list-stack';
    wrapEl.appendChild(container);
  }

  if (user?.role === 'employer') {
    if (guestBox) guestBox.classList.add('hidden');
    if (!container) return;
    container.classList.remove('hidden');
    container.className = 'jobs-list-stack';

    const myJobs = appState.jobs.filter(j => j.employerUid === user.uid);
    const myApps = appState.applications.filter(a => a.employerUid === user.uid);
    const acceptedCount = myApps.filter(a => a.status === 'accepted').length;

    container.innerHTML = `
      <div class="applicants-job-header-bar">
        <div>
          <h3>حساب صاحب العمل نشط: ${escapeHTML(user.name)}</h3>
          <div class="job-meta-list">
            <span><i class="fa-solid fa-users"></i> العمال المسجلون بالمنصة: ${appState.workers.length}</span>
            <span><i class="fa-solid fa-briefcase"></i> وظائفك: ${myJobs.length}</span>
            <span><i class="fa-solid fa-user-check"></i> المقبولون: ${acceptedCount}</span>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn-secondary-outline" onclick="navigateTo('applicants')">
            <i class="fa-solid fa-user-check"></i>
            <span>المقدمون</span>
          </button>
          <button class="btn-primary-solid" onclick="openRoleDashboard()">
            <i class="fa-solid fa-gauge"></i>
            <span>لوحة صاحب العمل</span>
          </button>
        </div>
      </div>

      <h4 class="grid-full-span" style="margin:6px 0;">العمال الموجودون على البرنامج (${appState.workers.length})</h4>
      ${
        appState.workers.length
          ? appState.workers.map(w => renderWorkerCardHTML(w)).join('')
          : `<div class="empty-state-box"><h4>لا يوجد عمال مسجلون حالياً</h4></div>`
      }
    `;
  } else {
    if (guestBox) guestBox.classList.remove('hidden');
    if (container) {
      container.innerHTML = '';
      container.classList.add('hidden');
    }
  }
}

// =====================================================
// Workers Directory + Visit Worker Profile + Direct Chat & Phone
// (Square Cards: Image Top, Text Below)
// =====================================================

function renderWorkerCardHTML(worker) {
  const safeUid = escapeHTML(worker.uid);
  const safeName = escapeHTML(worker.name || 'عامل');
  const safeCraft = escapeHTML(worker.craft || 'حرفي');
  const safeCity = escapeHTML(worker.city || worker.location || 'غير محدد');
  const safePhone = escapeHTML(worker.phone || '');
  const avatarSrc =
    worker.avatarUrl ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(worker.name || 'W')}&background=0d5bb8&color=fff&size=300`;

  const isBlocked = appState.currentUser?.role === 'employer' && isWorkerChatBlocked(appState.currentUser.uid, worker.uid);

  return `
    <div class="job-item-card">
      <div class="card-media-top">
        <img src="${avatarSrc}" alt="${safeName}" class="card-top-img" />
        <div class="card-top-badges">
          <span class="badge-new">${safeCraft}</span>
          ${worker.idCardImageUrl ? `<span class="badge-verified"><i class="fa-solid fa-id-card"></i> هوية موثقة</span>` : ''}
        </div>
      </div>

      <div class="card-body-content">
        <h4>${safeName}</h4>

        <div class="job-meta-list">
          <span><i class="fa-solid fa-location-dot"></i> ${safeCity}</span>
        </div>

        ${
          safePhone
            ? `<a href="tel:${safePhone}" class="card-phone-chip">
                <i class="fa-solid fa-phone"></i>
                <span dir="ltr">${safePhone}</span>
              </a>`
            : `<span style="font-size:12.5px;color:#5a6b87;"><i class="fa-solid fa-phone-slash"></i> رقم الهاتف غير مضاف</span>`
        }

        ${
          worker.bio
            ? `<div class="card-experience-box"><strong>الخبرة والمهارات:</strong> ${escapeHTML(worker.bio)}</div>`
            : ''
        }
      </div>

      <div class="card-footer-actions">
        <button class="btn-secondary-outline" onclick="openWorkerProfileModal('${safeUid}')">
          <i class="fa-solid fa-user"></i>
          <span>زيارة الملف</span>
        </button>
        ${
          isBlocked
            ? `<span class="chat-blocked-pill" style="flex:1;"><i class="fa-solid fa-ban"></i> الشات محظور</span>`
            : `<button class="btn-primary-solid" onclick="startDirectChatWithWorker('${safeUid}')">
                <i class="fa-solid fa-comments"></i>
                <span>شات</span>
              </button>`
        }
      </div>
    </div>
  `;
}

function renderWorkersDirectory() {
  const container = document.getElementById('workersContainer');
  if (!container) return;

  if (!appState.workers.length) {
    container.className = 'empty-state-box';
    container.innerHTML = `
      <div class="empty-icon"><i class="fa-solid fa-user-gear"></i></div>
      <h3>لا يوجد عمال مسجلون حتى الآن</h3>
      <p>المنصة في بدايتها، أنشئ ملفك المهني ليظهر لأصحاب العمل في منطقتك.</p>
      <button class="btn-primary-solid" onclick="openAuthModal('register','worker')">
        <i class="fa-solid fa-plus"></i>
        <span>إنشاء حساب عامل</span>
      </button>
    `;
    return;
  }

  container.className = 'jobs-list-stack';
  container.innerHTML = appState.workers.map(worker => renderWorkerCardHTML(worker)).join('');
}

function openWorkerProfileModal(workerUid) {
  const worker = appState.allUsers.find(u => u.uid === workerUid);
  if (!worker) {
    showToast('تعذر العثور على ملف العامل.');
    return;
  }

  const modal = document.getElementById('workerProfileModal');
  const avatarSrc =
    worker.avatarUrl ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(worker.name || 'W')}&background=0d5bb8&color=fff&size=300`;

  if (!modal) {
    alert(
      `الاسم: ${worker.name || 'عامل'}\n` +
      `الحرفة: ${worker.craft || 'غير محدد'}\n` +
      `المكان: ${worker.city || worker.location || 'غير محدد'}\n` +
      `رقم الهاتف: ${worker.phone || 'غير مضاف - استخدم الشات المباشر'}\n` +
      `نبذة الخبرة: ${worker.bio || 'لا توجد نبذة إضافية'}`
    );
    return;
  }

  document.getElementById('vpAvatar').src = avatarSrc;
  document.getElementById('vpName').textContent = worker.name || 'عامل';
  document.getElementById('vpCraft').textContent = worker.craft || 'حرفي';
  document.getElementById('vpLocation').textContent = worker.city || worker.location || 'غير محدد';
  document.getElementById('vpBio').textContent = worker.bio || 'عامل متاح للعمل والتواصل.';

  const verifiedBadge = document.getElementById('vpVerifiedBadge');
  if (verifiedBadge) {
    if (worker.idCardImageUrl || worker.verified) {
      verifiedBadge.classList.remove('hidden');
    } else {
      verifiedBadge.classList.add('hidden');
    }
  }

  const phoneEl = document.getElementById('vpPhone');
  const callLinkEl = document.getElementById('vpCallLink');
  if (worker.phone) {
    phoneEl.textContent = worker.phone;
    if (callLinkEl) {
      callLinkEl.href = `tel:${worker.phone}`;
      callLinkEl.classList.remove('hidden');
    }
  } else {
    phoneEl.textContent = 'غير مضاف (تواصل عبر الشات)';
    if (callLinkEl) callLinkEl.classList.add('hidden');
  }

  const chatBtn = document.getElementById('vpChatBtn');
  if (chatBtn) {
    const user = appState.currentUser;
    const isBlocked = user?.role === 'employer' && isWorkerChatBlocked(user.uid, worker.uid);
    if (user?.role === 'worker') {
      chatBtn.classList.add('hidden');
    } else if (isBlocked) {
      chatBtn.classList.remove('hidden');
      chatBtn.disabled = true;
      chatBtn.innerHTML = '<i class="fa-solid fa-ban"></i> <span>تم حظر وإغلاق الشات مع هذا العامل</span>';
      chatBtn.onclick = null;
    } else {
      chatBtn.classList.remove('hidden');
      chatBtn.disabled = false;
      chatBtn.innerHTML = '<i class="fa-solid fa-comments"></i> <span>بدء شات مباشر</span>';
      chatBtn.onclick = () => {
        closeWorkerProfileModal();
        startDirectChatWithWorker(worker.uid);
      };
    }
  }

  modal.classList.remove('hidden');
}

function closeWorkerProfileModal() {
  document.getElementById('workerProfileModal')?.classList.add('hidden');
}

async function startDirectChatWithWorker(workerUid) {
  const user = appState.currentUser;
  if (!user) {
    openAuthModal('login', 'employer');
    showToast('سجل الدخول أولاً لبدء الشات مع العامل.');
    return;
  }

  if (user.uid === workerUid) {
    showToast('هذا حسابك الشخصي.');
    return;
  }

  if (user.role !== 'employer') {
    showToast('الشات متاح بعد قبول صاحب العمل لطلب التقديم.');
    return;
  }

  const worker = appState.allUsers.find(u => u.uid === workerUid);
  if (!worker) {
    showToast('العامل غير موجود.');
    return;
  }

  const pairIds = [user.uid, worker.uid].sort();
  const directThreadId = `direct_${pairIds[0]}_${pairIds[1]}`;

  const existingDirect = appState.applications.find(a => a.id === directThreadId);
  if (existingDirect?.chatBlocked || isWorkerChatBlocked(user.uid, worker.uid)) {
    showToast('تم حظر وإغلاق المحادثة مع هذا العامل ولا يمكن فتحها مرة أخرى.');
    return;
  }

  try {
    if (db && firestoreFns) {
      await firestoreFns.setDoc(
        firestoreFns.doc(db, 'applications', directThreadId),
        {
          isDirectChat: true,
          employerUid: user.uid,
          employerName: user.name,
          workerUid: worker.uid,
          workerName: worker.name,
          workerPhone: worker.phone || '',
          jobTitle: `تواصل مباشر (${worker.craft || 'حرفي'})`,
          status: 'accepted',
          updatedAt: firestoreFns.serverTimestamp()
        },
        { merge: true }
      );
    }
  } catch (err) {
    console.error('Direct chat doc error:', err);
  }

  const contactInfo = worker.phone ? `${worker.name} • ${worker.phone}` : worker.name;
  openChatModal(directThreadId, contactInfo, `تواصل مع العامل (${worker.craft || 'حرفي'})`);
}

// =====================================================
// Employer "المقدمون" (Applicants) Navigation Page
// =====================================================

function renderApplicantsPage() {
  const container = document.getElementById('applicantsPageContainer');
  const user = appState.currentUser;
  if (!container) return;

  if (!user || user.role !== 'employer') {
    container.innerHTML = `
      <div class="empty-state-box">
        <h4>هذه الصفحة متاحة لأصحاب العمل فقط</h4>
      </div>
    `;
    return;
  }

  const myJobs = appState.jobs.filter(j => j.employerUid === user.uid);

  if (appState.selectedApplicantsJobId) {
    const selectedJob = myJobs.find(j => j.id === appState.selectedApplicantsJobId);
    if (!selectedJob) {
      appState.selectedApplicantsJobId = null;
    } else {
      renderApplicantsJobDetail(container, selectedJob);
      return;
    }
  }

  if (!myJobs.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        <div class="empty-icon"><i class="fa-solid fa-briefcase"></i></div>
        <h4>لم تقم برفع أي عروض عمل بعد</h4>
        <p>ارفع وظيفة من لوحة صاحب العمل لتظهر هنا وتتمكن من مراجعة المتقدمين وخبراتهم.</p>
        <button class="btn-primary-solid" onclick="openRoleDashboard()">
          <i class="fa-solid fa-plus-circle"></i>
          <span>الذهاب لنشر وظيفة</span>
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = myJobs.map(job => {
    const jobApps = appState.applications.filter(a => a.jobId === job.id);
    const pendingCount = jobApps.filter(a => a.status === 'pending').length;
    const acceptedCount = jobApps.filter(a => a.status === 'accepted').length;
    const offerDate = formatFirestoreDate(job.createdAt);

    return `
      <div class="job-item-card ${job.featured ? 'featured-job-card' : ''}">
        <div class="card-media-top">
          ${
            job.imageUrl
              ? `<img src="${job.imageUrl}" alt="صورة العمل" class="card-top-img" />`
              : `<div class="card-top-placeholder">
                  <i class="fa-solid ${getCategoryIcon(job.category)}"></i>
                  <span>${escapeHTML(job.category || 'عرض عمل')}</span>
                </div>`
          }
          <div class="card-top-badges">
            <span class="badge-verified"><i class="fa-solid fa-users"></i> المتقدمون: ${jobApps.length}</span>
            ${job.featured ? `<span class="badge-featured"><i class="fa-solid fa-star"></i> مميزة</span>` : ''}
          </div>
        </div>

        <div class="card-body-content">
          <h4>${escapeHTML(job.title || '')}</h4>

          <div class="job-meta-list">
            <span><i class="fa-regular fa-calendar"></i> تاريخ العرض: ${escapeHTML(offerDate)}</span>
            <span><i class="fa-solid fa-layer-group"></i> ${escapeHTML(job.category || '')}</span>
            <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(job.location || '')}</span>
            <span><i class="fa-solid fa-coins"></i> ${escapeHTML(job.pay || '')}</span>
          </div>

          <div class="job-meta-list" style="margin-top:4px;">
            <span class="status-pill pending">قيد المراجعة: ${pendingCount}</span>
            <span class="status-pill accepted">مقبول: ${acceptedCount}</span>
          </div>
        </div>

        <div class="card-footer-actions">
          <button class="btn-primary-solid" onclick="openApplicantsForJob('${escapeHTML(job.id)}')">
            <i class="fa-solid fa-users-viewfinder"></i>
            <span>عرض المتقدمين (${jobApps.length})</span>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function renderApplicantsJobDetail(container, job) {
  const applications = appState.applications.filter(a => a.jobId === job.id);
  const offerDate = formatFirestoreDate(job.createdAt);

  const headerBar = `
    <div class="applicants-job-header-bar">
      <div>
        <h3>المتقدمون على: ${escapeHTML(job.title || '')}</h3>
        <div class="job-meta-list">
          <span><i class="fa-regular fa-calendar"></i> تاريخ العرض: ${escapeHTML(offerDate)}</span>
          <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(job.location || '')}</span>
          <span><i class="fa-solid fa-coins"></i> ${escapeHTML(job.pay || '')}</span>
          <span><i class="fa-solid fa-users"></i> إجمالي المتقدمين: ${applications.length}</span>
        </div>
      </div>
      <button class="btn-secondary-outline" onclick="openApplicantsList()">
        <i class="fa-solid fa-arrow-right"></i>
        <span>العودة إلى العروض</span>
      </button>
    </div>
  `;

  if (!applications.length) {
    container.innerHTML = `
      ${headerBar}
      <div class="empty-state-box">
        <div class="empty-icon"><i class="fa-solid fa-user-clock"></i></div>
        <h4>لا يوجد متقدمون على هذا العرض حتى الآن</h4>
        <p>بمجرد تقديم أي عامل على هذا العرض سيظهر اسمه وخبرته ورقم هاتفه هنا.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    ${headerBar}
    ${applications.map(app => renderApplicantCardHTML(app, job, 'applicants')).join('')}
  `;
}

function renderApplicantCardHTML(app, job, source = 'applicants') {
  const workerUser = appState.allUsers.find(u => u.uid === app.workerUid);
  const workerName = app.workerName || workerUser?.name || 'عامل';
  const workerCraft = app.workerCraft || workerUser?.craft || 'حرفي';
  const workerCity = app.workerCity || workerUser?.city || workerUser?.location || 'غير محدد';
  const workerPhone = app.workerPhone || workerUser?.phone || '';
  const workerBio = app.workerBio || workerUser?.bio || 'لم يضف العامل نبذة عن خبرته بعد.';
  const avatarSrc =
    workerUser?.avatarUrl ||
    app.workerAvatar ||
    `https://ui-avatars.com/api/?name=${encodeURIComponent(workerName)}&background=0d5bb8&color=fff&size=300`;
  const applyDate = formatFirestoreDate(app.createdAt);

  const statusLabel =
    app.status === 'accepted' ? 'مقبول' : app.status === 'rejected' ? 'مرفوض' : 'بانتظار الرد';

  return `
    <div class="job-item-card">
      <div class="card-media-top">
        <img src="${avatarSrc}" alt="${escapeHTML(workerName)}" class="card-top-img" />
        <div class="card-top-badges">
          <span class="status-pill ${escapeHTML(app.status)}">${statusLabel}</span>
          ${workerUser?.idCardImageUrl ? `<span class="badge-verified"><i class="fa-solid fa-id-card"></i> هوية موثقة</span>` : ''}
        </div>
      </div>

      <div class="card-body-content">
        <h4>${escapeHTML(workerName)}</h4>

        <div class="job-meta-list">
          <span><i class="fa-solid fa-wrench"></i> ${escapeHTML(workerCraft)}</span>
          <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(workerCity)}</span>
          <span><i class="fa-regular fa-calendar-check"></i> التقديم: ${escapeHTML(applyDate)}</span>
        </div>

        ${
          workerPhone
            ? `<a href="tel:${escapeHTML(workerPhone)}" class="card-phone-chip">
                <i class="fa-solid fa-phone"></i>
                <span dir="ltr">${escapeHTML(workerPhone)}</span>
              </a>`
            : `<span style="font-size:12.5px;color:#5a6b87;"><i class="fa-solid fa-phone-slash"></i> رقم الهاتف غير مضاف</span>`
        }

        <div class="card-experience-box">
          <strong>الخبرة والمهارات:</strong>
          ${escapeHTML(workerBio)}
        </div>
      </div>

      <div class="card-footer-actions">
        ${
          app.workerUid
            ? `<button class="btn-secondary-outline" onclick="openWorkerProfileModal('${escapeHTML(app.workerUid)}')">
                <i class="fa-solid fa-user"></i>
                <span>الملف</span>
              </button>`
            : ''
        }

        ${
          app.status === 'accepted'
            ? app.chatBlocked
              ? `<span class="chat-blocked-pill"><i class="fa-solid fa-ban"></i> تم حظر وإغلاق الشات</span>`
              : `<button class="btn-primary-solid" onclick="openChatByAppId('${escapeHTML(app.id)}')">
                  <i class="fa-solid fa-comments"></i>
                  <span>فتح الشات</span>
                </button>
                <button class="btn-danger-outline" onclick="blockChatById('${escapeHTML(app.id)}')">
                  <i class="fa-solid fa-ban"></i>
                  <span>حظر الشات</span>
                </button>`
            : `<button class="btn-success-solid" onclick="acceptApplicantAndOpenChat('${escapeHTML(app.id)}', '${escapeHTML(job.id)}', '${source}')">
                <i class="fa-solid fa-check"></i>
                <span>قبول وفتح الشات</span>
              </button>
              ${
                app.status !== 'rejected'
                  ? `<button class="btn-danger-outline" onclick="updateApplicationStatus('${escapeHTML(app.id)}', 'rejected', '${escapeHTML(job.id)}', '${source}')">
                      <i class="fa-solid fa-xmark"></i>
                      <span>رفض</span>
                    </button>`
                  : ''
              }`
        }
      </div>
    </div>
  `;
}

function openApplicantsForJob(jobId) {
  appState.selectedApplicantsJobId = jobId;
  renderApplicantsPage();
}

function openApplicantsList() {
  appState.selectedApplicantsJobId = null;
  renderApplicantsPage();
}

// =====================================================
// Search and Filters
// =====================================================

function handleHeroSearch(e) {
  e.preventDefault();
  const keyword = document.getElementById('heroKeyword').value.trim().toLowerCase();
  const city = document.getElementById('heroCity').value;
  const workType = document.getElementById('heroWorkType').value;

  const filtered = appState.jobs.filter(job => {
    const title = (job.title || '').toLowerCase();
    const category = (job.category || '').toLowerCase();
    const matchKeyword = !keyword || title.includes(keyword) || category.includes(keyword);
    const matchCity = !city || (job.location || '').includes(city);
    const matchType = !workType || job.workType === workType;
    return matchKeyword && matchCity && matchType;
  });

  renderAllJobs(filtered);
  navigateTo('jobs');
}

function filterByCategory(categoryName) {
  const filtered = appState.jobs.filter(job => job.category === categoryName);
  renderAllJobs(filtered);
  navigateTo('jobs');
  showToast(`تم عرض قسم: ${categoryName}`);
}

function applySidebarFilters() {
  const gov = document.getElementById('sidebarGovernorate').value;
  const checkedTypes = Array.from(document.querySelectorAll('.work-type-chk:checked')).map(i => i.value);

  const filtered = appState.jobs.filter(job => {
    const matchGov = !gov || (job.location || '').includes(gov);
    const matchType = !checkedTypes.length || checkedTypes.includes(job.workType);
    return matchGov && matchType;
  });

  renderAllJobs(filtered);
  navigateTo('jobs');
}

function resetAllFilters() {
  document.getElementById('heroKeyword').value = '';
  document.getElementById('heroCity').value = '';
  document.getElementById('heroWorkType').value = '';
  document.getElementById('sidebarGovernorate').value = '';
  document.querySelectorAll('.work-type-chk').forEach(i => (i.checked = false));
  renderAllJobs();
}

// =====================================================
// Authentication Modal & Role-Specific Registration
// =====================================================

function openAuthModal(mode = 'login', defaultRole = 'worker') {
  currentAuthMode = mode;
  document.getElementById('authFormStep').classList.remove('hidden');
  document.getElementById('otpVerificationStep').classList.add('hidden');

  switchAuthTab(mode);

  const radio = document.querySelector(`input[name="accountRole"][value="${defaultRole}"]`);
  if (radio) radio.checked = true;
  toggleRoleRegisterFields();

  document.getElementById('authModal').classList.remove('hidden');
}

function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
}

function switchAuthTab(mode) {
  currentAuthMode = mode;
  document.getElementById('tabLogin').classList.toggle('active', mode === 'login');
  document.getElementById('tabRegister').classList.toggle('active', mode === 'register');

  const extraFields = document.getElementById('registerExtraFields');
  const submitBtn = document.getElementById('authSubmitBtn');

  if (mode === 'register') {
    extraFields.classList.remove('hidden');
    submitBtn.innerHTML = '<span>إنشاء الحساب والمتابعة</span>';
    toggleRoleRegisterFields();
  } else {
    extraFields.classList.add('hidden');
    submitBtn.innerHTML = '<span>تسجيل الدخول</span>';
  }
}

function toggleRoleRegisterFields() {
  const role = document.querySelector('input[name="accountRole"]:checked')?.value || 'worker';
  const workerBox = document.getElementById('workerOnlyRegFields');
  const employerBox = document.getElementById('employerOnlyRegFields');

  if (role === 'worker') {
    workerBox.classList.remove('hidden');
    employerBox.classList.add('hidden');
  } else {
    workerBox.classList.add('hidden');
    employerBox.classList.remove('hidden');
  }
}

function generateSixDigitOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  if (!firebaseReady || !auth || !db) {
    showToast('Firebase غير متصل حالياً.');
    return;
  }

  const submitBtn = document.getElementById('authSubmitBtn');
  const role = document.querySelector('input[name="accountRole"]:checked')?.value || 'worker';
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;

  const originalText = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span>جارٍ المعالجة...</span>';

  try {
    if (currentAuthMode === 'register') {
      const fullName = document.getElementById('authFullName').value.trim();
      const location = document.getElementById('authLocation').value.trim();
      const phone = document.getElementById('authPhone')?.value.trim() || '';

      if (!fullName || !location) {
        showToast('أدخل الاسم والمكان أولاً.');
        return;
      }

      if (!phone) {
        showToast('يرجى إدخال رقم الهاتف للتواصل.');
        return;
      }

      if (role === 'worker') {
        const craft = document.getElementById('authWorkerCraft').value;
        const bio = document.getElementById('authWorkerBio')?.value.trim() || '';
        const idFile = document.getElementById('workerIdCardInput').files?.[0];

        if (!craft) {
          showToast('اختر الحرفة الخاصة بك.');
          return;
        }
        if (!idFile) {
          showToast('يرجى إرفاق صورة البطاقة الشخصية للتوثيق.');
          return;
        }

        isRegisteringAccount = true;
        const idCardImageUrl = await compressImageToDataURL(idFile, 640, 0.72);
        const credential = await firebaseAuthFns.createUserWithEmailAndPassword(auth, email, password);
        await firebaseAuthFns.updateProfile(credential.user, { displayName: fullName });

        const profile = {
          uid: credential.user.uid,
          name: fullName,
          email,
          phone,
          role: 'worker',
          craft,
          bio,
          city: location,
          location,
          idCardImageUrl,
          avatarUrl: '',
          profilePublished: true,
          verified: true,
          createdAt: firestoreFns.serverTimestamp(),
          updatedAt: firestoreFns.serverTimestamp()
        };

        await firestoreFns.setDoc(firestoreFns.doc(db, 'users', credential.user.uid), profile);
        appState.currentUser = profile;

        e.target.reset();
        document.getElementById('workerIdPreview')?.classList.add('hidden');
        const idNameEl = document.getElementById('workerIdCardName');
        if (idNameEl) idNameEl.textContent = 'ارفع صورة البطاقة الشخصية';

        applyRoleNavbarVisibility();
        updateHeaderForLoggedUser();
        closeAuthModal();
        await loadPublicData();
        openRoleDashboard();
        showToast('تم إنشاء حساب العامل وتوثيق البطاقة بنجاح.');

      } else {
        const placeFile = document.getElementById('employerPlaceInput').files?.[0];
        if (!placeFile) {
          showToast('يرجى إرفاق صورة لمقر العمل أو المحل.');
          return;
        }

        isRegisteringAccount = true;
        const placeImageUrl = await compressImageToDataURL(placeFile, 680, 0.72);
        const credential = await firebaseAuthFns.createUserWithEmailAndPassword(auth, email, password);
        await firebaseAuthFns.updateProfile(credential.user, { displayName: fullName });

        try {
          await firebaseAuthFns.sendEmailVerification(credential.user);
        } catch (_) {}

        const otpCode = generateSixDigitOtp();
        pendingEmployerOtp = otpCode;
        pendingEmployerUid = credential.user.uid;

        const profile = {
          uid: credential.user.uid,
          name: fullName,
          email,
          phone,
          role: 'employer',
          location,
          city: location,
          placeImageUrl,
          avatarUrl: placeImageUrl,
          otpCode,
          verified: false,
          plan: 'basic',
          planStatus: 'active',
          createdAt: firestoreFns.serverTimestamp(),
          updatedAt: firestoreFns.serverTimestamp()
        };

        await firestoreFns.setDoc(firestoreFns.doc(db, 'users', credential.user.uid), profile);
        appState.currentUser = profile;

        e.target.reset();
        document.getElementById('employerPlacePreview')?.classList.add('hidden');
        const placeNameEl = document.getElementById('employerPlaceName');
        if (placeNameEl) placeNameEl.textContent = 'ارفع صورة لمكان العمل';

        showEmployerOtpScreen(email, otpCode);
      }

    } else {
      const credential = await firebaseAuthFns.signInWithEmailAndPassword(auth, email, password);
      const userSnap = await firestoreFns.getDoc(firestoreFns.doc(db, 'users', credential.user.uid));

      if (userSnap.exists()) {
        const data = userSnap.data();
        appState.currentUser = { uid: credential.user.uid, ...data };
      }

      e.target.reset();
      applyRoleNavbarVisibility();
      updateHeaderForLoggedUser();
      closeAuthModal();
      await loadPublicData();
      openRoleDashboard();
      showToast('تم تسجيل الدخول بنجاح.');
    }
  } catch (error) {
    console.error('Auth error:', error);
    const messages = {
      'auth/email-already-in-use': 'البريد الإلكتروني مسجل بالفعل.',
      'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
      'auth/weak-password': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.',
      'auth/invalid-credential': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
    };
    showToast(messages[error.code] || `حدث خطأ: ${error.message}`);
  } finally {
    isRegisteringAccount = false;
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalText;
  }
}

function showEmployerOtpScreen(email, otpCode) {
  document.getElementById('authFormStep').classList.add('hidden');
  document.getElementById('otpVerificationStep').classList.remove('hidden');
  document.getElementById('otpTargetEmailText').textContent =
    `تم إرسال رمز التحقق المكون من 6 أرقام إلى: ${email}`;

  document.getElementById('otpDemoHint').innerHTML =
    `<i class="fa-solid fa-envelope-open-text"></i> تم إرسال رمز التحقق إلى بريدك. رمز التفعيل للاختبار: <strong style="font-size:16px;letter-spacing:3px;">${otpCode}</strong>`;

  const boxes = document.querySelectorAll('.otp-box');
  boxes.forEach(b => (b.value = ''));
  boxes[0]?.focus();
}

async function verifyEmployerOtp(e) {
  e.preventDefault();
  const entered = Array.from(document.querySelectorAll('.otp-box')).map(b => b.value).join('');

  if (entered.length < 6) {
    showToast('أدخل الأرقام الستة كاملة.');
    return;
  }

  if (entered !== pendingEmployerOtp) {
    showToast('رمز التحقق غير صحيح، تأكد من الأرقام المرسلة.');
    return;
  }

  try {
    if (pendingEmployerUid && db) {
      await firestoreFns.updateDoc(firestoreFns.doc(db, 'users', pendingEmployerUid), {
        verified: true,
        otpVerifiedAt: firestoreFns.serverTimestamp()
      });
    }

    if (appState.currentUser) {
      appState.currentUser.verified = true;
    }

    applyRoleNavbarVisibility();
    updateHeaderForLoggedUser();
    closeAuthModal();
    await loadPublicData();
    openRoleDashboard();
    showToast('تم تفعيل حساب صاحب العمل بنجاح!');
  } catch (err) {
    console.error(err);
    showToast('حدث خطأ أثناء تفعيل الحساب.');
  }
}

function resendEmployerOtp() {
  if (!appState.currentUser) return;
  const newOtp = generateSixDigitOtp();
  pendingEmployerOtp = newOtp;
  showEmployerOtpScreen(appState.currentUser.email, newOtp);
  showToast('تم إعادة إرسال رمز مكون من 6 أرقام.');
}

// =====================================================
// Header & Role Dashboards
// =====================================================

function updateHeaderForLoggedUser() {
  const user = appState.currentUser;
  const authActions = document.getElementById('authActions');
  const userMenu = document.getElementById('userMenu');

  if (!user) {
    authActions?.classList.remove('hidden');
    userMenu?.classList.add('hidden');
    return;
  }

  authActions?.classList.add('hidden');
  userMenu?.classList.remove('hidden');

  document.getElementById('loggedUserName').textContent = user.name || 'مستخدم';
  document.getElementById('dropdownUserName').textContent = user.name || 'مستخدم';

  const roleLabels = {
    worker: 'حساب عامل / حرفي',
    employer: user.verified ? 'صاحب عمل موثق ✓' : 'صاحب عمل'
  };
  document.getElementById('dropdownUserRole').textContent = roleLabels[user.role] || '';

  const navAvatar = document.getElementById('navUserAvatar');
  const navIcon = document.getElementById('navDefaultUserIcon');
  if (user.avatarUrl) {
    navAvatar.src = user.avatarUrl;
    navAvatar.classList.remove('hidden');
    navIcon.classList.add('hidden');
  } else {
    navAvatar.classList.add('hidden');
    navIcon.classList.remove('hidden');
  }

  const badgeText = {
    worker: 'واجهة العامل',
    employer: 'واجهة صاحب العمل'
  };
  document.getElementById('roleBadgeText').textContent = badgeText[user.role] || 'لوحة التحكم';
}

function openRoleDashboard() {
  const user = appState.currentUser;
  if (!user) return;

  if (user.role === 'worker') {
    document.getElementById('workerWelcomeTitle').textContent = `أهلاً بك يا ${user.name}`;
    document.getElementById('workerSubLocation').textContent =
      `${user.craft || 'حرفي'} • ${user.city || user.location || 'حدد منطقتك'}`;

    const wAvatar = document.getElementById('workerDashAvatar');
    if (wAvatar) {
      if (user.avatarUrl) {
        wAvatar.src = user.avatarUrl;
        wAvatar.classList.remove('hidden');
      } else {
        wAvatar.src = '';
        wAvatar.classList.add('hidden');
      }
    }

    const craftEl = document.getElementById('workerCraftSelect');
    const cityEl = document.getElementById('workerCityInput');
    const phoneEl = document.getElementById('workerPhoneInput');
    const bioEl = document.getElementById('workerBioInput');
    if (craftEl) craftEl.value = user.craft || '';
    if (cityEl) cityEl.value = user.city || user.location || '';
    if (phoneEl) phoneEl.value = user.phone || '';
    if (bioEl) bioEl.value = user.bio || '';

    renderWorkerDashboardFeed();
    renderWorkerApplications();
    navigateTo('worker-dashboard');

  } else if (user.role === 'employer') {
    const activePlanObj = PLANS_CATALOG[user.plan] || PLANS_CATALOG.basic;
    const pendingBadge =
      user.planStatus === 'pending_payment' && user.requestedPlan
        ? ` • بانتظار تأكيد دفع (${PLANS_CATALOG[user.requestedPlan]?.title || user.requestedPlan})`
        : '';

    document.getElementById('employerWelcomeTitle').textContent =
      `أهلاً بك يا ${user.name} ${user.verified ? '✓' : ''}`;
    document.getElementById('employerSubLocation').textContent =
      `المقر: ${user.location || 'غير محدد'} • الباقة المفعلة: ${activePlanObj.title}${pendingBadge}`;

    const eAvatar = document.getElementById('employerDashAvatar');
    if (eAvatar) {
      if (user.avatarUrl) {
        eAvatar.src = user.avatarUrl;
        eAvatar.classList.remove('hidden');
      } else {
        eAvatar.src = '';
        eAvatar.classList.add('hidden');
      }
    }

    renderEmployerJobsList();
    navigateTo('employer-dashboard');
  }
}

async function logoutUser() {
  try {
    closeSettingsDropdown();
    closeChatModal();
    closeWorkerProfileModal();
    closeSettingsModal();
    if (auth) await firebaseAuthFns.signOut(auth);
    appState.currentUser = null;
    appState.workerApplications = [];
    appState.employerApplications = [];
    appState.selectedApplicantsJobId = null;
    applyRoleNavbarVisibility();
    updateHeaderForLoggedUser();
    renderEmployersPortalView();
    navigateTo('home');
    showToast('تم تسجيل الخروج بنجاح.');
  } catch (error) {
    showToast('تعذر تسجيل الخروج.');
  }
}

// =====================================================
// Worker Profile Save (With Form Reset/Refresh)
// =====================================================

async function saveWorkerProfile(e) {
  e.preventDefault();
  const user = appState.currentUser;
  if (!user || user.role !== 'worker') return;

  const craft = document.getElementById('workerCraftSelect').value;
  const city = document.getElementById('workerCityInput').value.trim();
  const bio = document.getElementById('workerBioInput').value.trim();
  const phone = document.getElementById('workerPhoneInput')?.value.trim() || user.phone || '';

  if (!craft || !city) {
    showToast('أكمل الحرفة والمنطقة أولاً.');
    return;
  }

  try {
    await firestoreFns.setDoc(
      firestoreFns.doc(db, 'users', user.uid),
      {
        craft,
        city,
        location: city,
        bio,
        phone,
        profilePublished: true,
        updatedAt: firestoreFns.serverTimestamp()
      },
      { merge: true }
    );

    Object.assign(appState.currentUser, { craft, city, location: city, bio, phone });

    e.target.reset();
    document.getElementById('workerSubLocation').textContent = `${craft} • ${city}`;

    await loadPublicData();
    showToast('تم حفظ ونشر بياناتك في دليل العمال بنجاح.');
  } catch (error) {
    console.error(error);
    showToast('تعذر حفظ البيانات.');
  }
}

function renderWorkerDashboardFeed() {
  const container = document.getElementById('workerJobsFeed');
  if (!container) return;

  if (!appState.jobs.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        <h4>لا توجد وظائف منشورة بعد</h4>
        <p>ستظهر الوظائف الجديدة هنا فور نشرها.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = appState.jobs.map(createJobCardHTML).join('');
}

// =====================================================
// Apply To Job & Worker Applications Status + Chat
// =====================================================

async function applyToJob(jobId) {
  const user = appState.currentUser;
  if (!user) {
    openAuthModal('login', 'worker');
    showToast('سجل الدخول بحساب عامل أولاً.');
    return;
  }
  if (user.role !== 'worker') {
    showToast('التقديم متاح لحسابات العمال فقط.');
    return;
  }

  try {
    const existingQuery = firestoreFns.query(
      firestoreFns.collection(db, 'applications'),
      firestoreFns.where('jobId', '==', jobId),
      firestoreFns.where('workerUid', '==', user.uid)
    );
    const existing = await firestoreFns.getDocs(existingQuery);
    if (!existing.empty) {
      showToast('أنت قدمت على هذه الوظيفة بالفعل.');
      return;
    }

    const job = appState.jobs.find(item => item.id === jobId);
    if (!job) {
      showToast('الوظيفة غير موجودة.');
      return;
    }

    await firestoreFns.addDoc(firestoreFns.collection(db, 'applications'), {
      jobId,
      jobTitle: job.title,
      employerUid: job.employerUid,
      employerName: job.employerName || 'صاحب العمل',
      workerUid: user.uid,
      workerName: user.name,
      workerEmail: user.email,
      workerPhone: user.phone || '',
      workerCraft: user.craft || 'حرفي',
      workerCity: user.city || user.location || 'غير محدد',
      workerBio: user.bio || '',
      workerAvatar: user.avatarUrl || '',
      status: 'pending',
      chatBlocked: false,
      createdAt: firestoreFns.serverTimestamp()
    });

    await loadPublicData();
    showToast('تم إرسال طلب التقديم بنجاح وسيظهر لصاحب العمل فوراً.');
  } catch (error) {
    console.error('Application error:', error);
    showToast('تعذر إرسال طلب التقديم.');
  }
}

function renderWorkerApplications() {
  const container = document.getElementById('workerApplicationsList');
  const user = appState.currentUser;
  if (!container || !user) return;

  if (!appState.workerApplications.length) {
    container.innerHTML = `<p style="font-size:13px;color:#5a6b87;">لم تقدم على أي وظائف بعد.</p>`;
    return;
  }

  container.innerHTML = appState.workerApplications.map(app => {
    const statusText =
      app.status === 'accepted' ? 'مقبول' : app.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة';

    let actionHTML = '';
    if (app.status === 'accepted') {
      if (app.chatBlocked) {
        actionHTML = `
          <span class="chat-blocked-pill" style="width:auto;">
            <i class="fa-solid fa-ban"></i>
            <span>الشات مغلق (محظور)</span>
          </span>
        `;
      } else {
        actionHTML = `
          <button class="btn-primary-solid" onclick="openChatByAppId('${escapeHTML(app.id)}')">
            <i class="fa-solid fa-comments"></i>
            <span>فتح الشات</span>
          </button>
        `;
      }
    }

    return `
      <div class="job-item-card">
        <div class="job-item-info">
          <h4>${escapeHTML(app.jobTitle)}</h4>
          <div class="job-meta-list">
            <span><i class="fa-solid fa-building"></i> ${escapeHTML(app.employerName || 'صاحب العمل')}</span>
            <span class="status-pill ${escapeHTML(app.status)}">${statusText}</span>
          </div>
        </div>
        ${actionHTML}
      </div>
    `;
  }).join('');
}

async function loadWorkerApplications() {
  if (!appState.currentUser || !db) return;
  const q = firestoreFns.query(
    firestoreFns.collection(db, 'applications'),
    firestoreFns.where('workerUid', '==', appState.currentUser.uid)
  );
  const snap = await firestoreFns.getDocs(q);
  appState.workerApplications = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderWorkerApplications();
}

// =====================================================
// Employer - Publish Job (With Image + Reset Form)
// =====================================================

async function publishNewJob(e) {
  e.preventDefault();
  const user = appState.currentUser;
  if (!user || user.role !== 'employer') {
    showToast('يجب تسجيل الدخول بحساب صاحب عمل.');
    return;
  }

  const btn = document.getElementById('publishJobBtn');
  btn.disabled = true;

  const imgFile = document.getElementById('jobImageInput').files?.[0];

  try {
    const imageUrl = imgFile ? await compressImageToDataURL(imgFile, 700, 0.72) : '';

    const newJob = {
      employerUid: user.uid,
      employerEmail: user.email,
      employerName: user.name,
      employerVerified: Boolean(user.verified),
      title: document.getElementById('jobTitleInput').value.trim(),
      category: document.getElementById('jobCategoryInput').value,
      location: document.getElementById('jobLocationInput').value.trim(),
      workType: document.getElementById('jobTypeInput').value,
      pay: document.getElementById('jobPayInput').value.trim(),
      desc: document.getElementById('jobDescInput').value.trim(),
      featured: Boolean(document.getElementById('jobFeaturedInput').checked),
      imageUrl,
      status: 'active',
      createdAt: firestoreFns.serverTimestamp()
    };

    if (!newJob.title || !newJob.category || !newJob.location || !newJob.pay || !newJob.desc) {
      showToast('أكمل جميع بيانات الوظيفة.');
      return;
    }

    await firestoreFns.addDoc(firestoreFns.collection(db, 'jobs'), newJob);

    e.target.reset();
    document.getElementById('jobImagePreview')?.classList.add('hidden');
    const fileLabelEl = document.getElementById('jobImageFileName');
    if (fileLabelEl) fileLabelEl.textContent = 'اختر صورة لمكان العمل أو طبيعة الشغل';

    await loadPublicData();
    renderEmployerJobsList();
    renderApplicantsPage();
    showToast('تم نشر الوظيفة وتفريغ الحقول بنجاح.');
  } catch (error) {
    console.error('Publish job error:', error);
    showToast('تعذر نشر الوظيفة.');
  } finally {
    btn.disabled = false;
  }
}

// =====================================================
// Employer - Jobs & Applicants (Accept / Reject + Open Chat + Block)
// =====================================================

async function renderEmployerJobsList() {
  const container = document.getElementById('employerJobsList');
  const user = appState.currentUser;
  if (!container || !user) return;

  const myJobs = appState.jobs.filter(job => job.employerUid === user.uid);

  if (!myJobs.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        <h4>لم تقم بنشر أي وظائف بعد</h4>
        <p>استخدم النموذج لإضافة أول إعلان وظيفة مع صورة العمل.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = myJobs.map(job => {
    const jobApplicantsCount = appState.applications.filter(a => a.jobId === job.id).length;
    const offerDate = formatFirestoreDate(job.createdAt);

    return `
      <div class="job-item-card ${job.featured ? 'featured-job-card' : ''}">
        <div class="card-media-top">
          ${
            job.imageUrl
              ? `<img src="${job.imageUrl}" alt="صورة العمل" class="card-top-img" />`
              : `<div class="card-top-placeholder">
                  <i class="fa-solid ${getCategoryIcon(job.category)}"></i>
                  <span>${escapeHTML(job.category || 'وظيفة')}</span>
                </div>`
          }
          <div class="card-top-badges">
            <span class="badge-verified"><i class="fa-solid fa-users"></i> المتقدمون: ${jobApplicantsCount}</span>
            ${job.featured ? `<span class="badge-featured"><i class="fa-solid fa-star"></i> مميز</span>` : ''}
          </div>
        </div>

        <div class="card-body-content">
          <h4>${escapeHTML(job.title)}</h4>
          <div class="job-meta-list">
            <span><i class="fa-solid fa-layer-group"></i> ${escapeHTML(job.category)}</span>
            <span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(job.location)}</span>
            <span><i class="fa-solid fa-coins"></i> ${escapeHTML(job.pay)}</span>
            <span><i class="fa-regular fa-calendar"></i> ${escapeHTML(offerDate)}</span>
          </div>
        </div>

        <div class="card-footer-actions">
          <button class="btn-secondary-outline" onclick="viewJobApplications('${escapeHTML(job.id)}')">
            <i class="fa-solid fa-users"></i>
            <span>المتقدمون (${jobApplicantsCount})</span>
          </button>
          <button class="btn-danger-outline" onclick="deleteJob('${escapeHTML(job.id)}')">
            <i class="fa-solid fa-trash"></i>
            <span>حذف</span>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

async function viewJobApplications(jobId) {
  const user = appState.currentUser;
  if (!user || user.role !== 'employer') return;

  const job = appState.jobs.find(item => item.id === jobId);
  if (!job) return;

  try {
    const applications = appState.applications.filter(doc => doc.jobId === jobId);
    const container = document.getElementById('employerJobsList');
    const offerDate = formatFirestoreDate(job.createdAt);

    const headerBar = `
      <div class="applicants-job-header-bar">
        <div>
          <h3>المتقدمون على: ${escapeHTML(job.title)}</h3>
          <div class="job-meta-list">
            <span><i class="fa-regular fa-calendar"></i> تاريخ العرض: ${escapeHTML(offerDate)}</span>
            <span><i class="fa-solid fa-users"></i> المتقدمون: ${applications.length}</span>
          </div>
        </div>
        <button class="btn-secondary-outline" onclick="renderEmployerJobsList()">
          <i class="fa-solid fa-arrow-right"></i>
          <span>العودة للوظائف</span>
        </button>
      </div>
    `;

    if (!applications.length) {
      container.innerHTML = `
        ${headerBar}
        <div class="empty-state-box">
          <h4>لا يوجد متقدمون على هذه الوظيفة حتى الآن</h4>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      ${headerBar}
      ${applications.map(app => renderApplicantCardHTML(app, job, 'dashboard')).join('')}
    `;
  } catch (error) {
    console.error(error);
    showToast('تعذر تحميل المتقدمين.');
  }
}

async function acceptApplicantAndOpenChat(applicationId, jobId, source = 'dashboard') {
  try {
    await firestoreFns.updateDoc(firestoreFns.doc(db, 'applications', applicationId), {
      status: 'accepted',
      updatedAt: firestoreFns.serverTimestamp()
    });

    await loadPublicData();
    showToast('تم قبول العامل وفتح الشات بينكما!');

    if (source === 'applicants') {
      appState.selectedApplicantsJobId = jobId;
      renderApplicantsPage();
    } else {
      await viewJobApplications(jobId);
    }

    const appDoc = appState.applications.find(a => a.id === applicationId);
    const jobDoc = appState.jobs.find(j => j.id === jobId);
    if (appDoc && !appDoc.chatBlocked) {
      openChatModal(
        applicationId,
        appDoc.workerName || 'العامل',
        jobDoc?.title || appDoc.jobTitle || 'وظيفة'
      );
    }
  } catch (error) {
    console.error(error);
    showToast('تعذر قبول المتقدم.');
  }
}

async function updateApplicationStatus(applicationId, status, jobId, source = 'dashboard') {
  if (status === 'accepted') {
    await acceptApplicantAndOpenChat(applicationId, jobId, source);
    return;
  }

  try {
    await firestoreFns.updateDoc(firestoreFns.doc(db, 'applications', applicationId), {
      status,
      updatedAt: firestoreFns.serverTimestamp()
    });

    await loadPublicData();
    showToast('تم رفض الطلب.');

    if (source === 'applicants') {
      appState.selectedApplicantsJobId = jobId;
      renderApplicantsPage();
    } else {
      await viewJobApplications(jobId);
    }
  } catch (error) {
    console.error(error);
    showToast('تعذر تحديث حالة الطلب.');
  }
}

// =====================================================
// Real-Time Chat Between Employer & Worker + Employer Block
// =====================================================

function applyChatBlockedUI(isBlocked) {
  const blockedNotice = document.getElementById('chatBlockedNotice');
  const inputForm = document.getElementById('chatInputForm');
  const blockBtn = document.getElementById('chatBlockBtn');
  const isEmployer = appState.currentUser?.role === 'employer';

  if (isBlocked) {
    blockedNotice?.classList.remove('hidden');
    inputForm?.classList.add('hidden');
    blockBtn?.classList.add('hidden');
  } else {
    blockedNotice?.classList.add('hidden');
    inputForm?.classList.remove('hidden');
    if (blockBtn) {
      if (isEmployer) {
        blockBtn.classList.remove('hidden');
      } else {
        blockBtn.classList.add('hidden');
      }
    }
  }
}

function openChatByAppId(applicationId) {
  const user = appState.currentUser;
  const appDoc = appState.applications.find(a => a.id === applicationId);
  if (!appDoc) {
    showToast('تعذر العثور على المحادثة.');
    return;
  }

  const jobDoc = appState.jobs.find(j => j.id === appDoc.jobId);
  const partnerName =
    user?.role === 'employer'
      ? (appDoc.workerName || 'العامل')
      : (appDoc.employerName || 'صاحب العمل');
  const jobTitle = jobDoc?.title || appDoc.jobTitle || 'وظيفة';

  openChatModal(applicationId, partnerName, jobTitle);
}

function openChatModal(applicationId, partnerName, jobTitle) {
  if (!appState.currentUser) {
    showToast('سجل الدخول أولاً.');
    return;
  }

  const appDoc = appState.applications.find(a => a.id === applicationId);
  if (appDoc?.chatBlocked) {
    showToast('تم حظر وإغلاق هذه المحادثة من قِبل صاحب العمل، ولا يمكن فتحها مرة أخرى.');
    return;
  }

  if (appDoc && !appDoc.isDirectChat && appDoc.status !== 'accepted') {
    showToast('لا يمكن فتح الشات إلا بعد قبول المتقدم على العمل.');
    return;
  }

  appState.activeChatAppId = applicationId;
  document.getElementById('chatPartnerName').textContent = partnerName || 'محادثة العمل';
  document.getElementById('chatJobSubtitle').textContent = `بخصوص: ${jobTitle || 'وظيفة'}`;
  applyChatBlockedUI(false);
  document.getElementById('chatModal').classList.remove('hidden');

  if (appState.chatUnsubscribe) {
    appState.chatUnsubscribe();
    appState.chatUnsubscribe = null;
  }
  if (appState.chatDocUnsubscribe) {
    appState.chatDocUnsubscribe();
    appState.chatDocUnsubscribe = null;
  }

  // الاستماع لحالة المحادثة (لو صاحب العمل حظر الشات أثناء فتحه يتقفل فوراً)
  const appRef = firestoreFns.doc(db, 'applications', applicationId);
  appState.chatDocUnsubscribe = firestoreFns.onSnapshot(
    appRef,
    (docSnap) => {
      if (!docSnap.exists()) return;
      const data = docSnap.data();
      applyChatBlockedUI(Boolean(data.chatBlocked));
    },
    (err) => console.error('Chat doc snapshot error:', err)
  );

  const messagesRef = firestoreFns.collection(db, 'applications', applicationId, 'messages');
  const q = firestoreFns.query(messagesRef, firestoreFns.orderBy('createdAt', 'asc'));

  appState.chatUnsubscribe = firestoreFns.onSnapshot(
    q,
    (snapshot) => {
      const container = document.getElementById('chatMessagesContainer');
      if (!container) return;

      if (snapshot.empty) {
        container.innerHTML = `
          <div style="text-align:center;color:#5a6b87;font-size:13px;margin:auto;">
            تم فتح غرفة المحادثة بنجاح. ابدأ بإرسال أول رسالة للاتفاق على موعد ومكان العمل.
          </div>
        `;
        return;
      }

      container.innerHTML = snapshot.docs.map(doc => {
        const msg = doc.data();
        const isMe = msg.senderUid === appState.currentUser.uid;
        return `
          <div class="chat-bubble ${isMe ? 'me' : 'other'}">
            <div>${escapeHTML(msg.text)}</div>
            <small>${escapeHTML(msg.senderName || '')}</small>
          </div>
        `;
      }).join('');

      container.scrollTop = container.scrollHeight;
    },
    (err) => console.error('Chat messages snapshot error:', err)
  );
}

function closeChatModal() {
  document.getElementById('chatModal').classList.add('hidden');
  appState.activeChatAppId = null;
  if (appState.chatUnsubscribe) {
    appState.chatUnsubscribe();
    appState.chatUnsubscribe = null;
  }
  if (appState.chatDocUnsubscribe) {
    appState.chatDocUnsubscribe();
    appState.chatDocUnsubscribe = null;
  }
}

async function blockChatById(applicationId) {
  const user = appState.currentUser;
  if (!user || user.role !== 'employer' || !applicationId || !db) {
    showToast('حظر الشات متاح لصاحب العمل فقط.');
    return;
  }

  if (!confirm('هل أنت متأكد من حظر وإغلاق هذا الشات نهائياً؟ لن يتمكن العامل من فتح هذه المحادثة مرة أخرى.')) {
    return;
  }

  try {
    await firestoreFns.updateDoc(firestoreFns.doc(db, 'applications', applicationId), {
      chatBlocked: true,
      chatBlockedBy: user.uid,
      chatBlockedAt: firestoreFns.serverTimestamp(),
      updatedAt: firestoreFns.serverTimestamp()
    });

    if (appState.activeChatAppId === applicationId) {
      closeChatModal();
    }

    await loadPublicData();
    showToast('تم حظر وإغلاق الشات نهائياً.');
  } catch (error) {
    console.error('Block chat error:', error);
    showToast('تعذر حظر الشات.');
  }
}

async function blockActiveChat() {
  if (!appState.activeChatAppId) return;
  await blockChatById(appState.activeChatAppId);
}

async function sendChatMessage(e) {
  e.preventDefault();
  const input = document.getElementById('chatMessageInput');
  const text = input.value.trim();
  const appId = appState.activeChatAppId;
  const user = appState.currentUser;

  if (!text || !appId || !user || !db) return;

  const activeApp = appState.applications.find(a => a.id === appId);
  if (activeApp?.chatBlocked) {
    showToast('تم حظر وإغلاق هذه المحادثة ولا يمكن إرسال رسائل.');
    applyChatBlockedUI(true);
    return;
  }

  input.value = '';

  try {
    await firestoreFns.addDoc(
      firestoreFns.collection(db, 'applications', appId, 'messages'),
      {
        text,
        senderUid: user.uid,
        senderName: user.name,
        senderRole: user.role,
        createdAt: firestoreFns.serverTimestamp()
      }
    );
  } catch (error) {
    console.error('Send chat error:', error);
    showToast('تعذر إرسال الرسالة.');
  }
}

// =====================================================
// Delete Job & Paid Plan Request + Vodafone Cash Unlock
// =====================================================

async function deleteJob(jobId) {
  const user = appState.currentUser;
  if (!user) return;

  const job = appState.jobs.find(item => item.id === jobId);
  if (!job || job.employerUid !== user.uid) {
    showToast('لا تملك صلاحية حذف هذه الوظيفة.');
    return;
  }

  if (!confirm('هل أنت متأكد من حذف الوظيفة؟')) return;

  try {
    await firestoreFns.deleteDoc(firestoreFns.doc(db, 'jobs', jobId));
    await loadPublicData();
    await renderEmployerJobsList();
    renderApplicantsPage();
    showToast('تم حذف الوظيفة.');
  } catch (error) {
    console.error(error);
    showToast('تعذر حذف الوظيفة.');
  }
}

function openPlanPaymentModal(planKey = 'pro') {
  const user = appState.currentUser;
  if (!user) {
    openAuthModal('register', 'employer');
    showToast('سجل الدخول أو أنشئ حساب صاحب عمل لطلب الباقة.');
    return;
  }

  const planObj = PLANS_CATALOG[planKey] || PLANS_CATALOG.pro;
  appState.selectedPlanKey = planObj.key;
  appState.selectedPlanTitle = planObj.title;
  appState.selectedPlanPrice = planObj.priceLabel;

  const modal = document.getElementById('planPaymentModal');
  if (!modal) {
    const whatsappMsg = encodeURIComponent(
      `مرحباً، أنا ${user.name} (${user.email}) وأريد الاشتراك في ${planObj.title} (${planObj.priceLabel}) على منصة فرصة، وسأحوّل المبلغ على فودافون كاش ${PAYMENT_CONFIG.vodafoneCashNumber}.`
    );
    alert(
      `الباقة المختارة: ${planObj.title} (${planObj.priceLabel})\n` +
      `لا يتم تفعيل الباقة إلا بعد التحويل على رقم فودافون كاش: ${PAYMENT_CONFIG.vodafoneCashNumber}\n` +
      `للتواصل السريع: https://wa.me/${PAYMENT_CONFIG.whatsappPhone}?text=${whatsappMsg}`
    );
    return;
  }

  document.getElementById('paymentPlanName').textContent = planObj.title;
  document.getElementById('paymentPlanPrice').textContent = planObj.priceLabel;
  document.getElementById('paymentWalletNumber').textContent = PAYMENT_CONFIG.vodafoneCashNumber;

  const waLink = document.getElementById('paymentWhatsappLink');
  if (waLink) {
    const msg = encodeURIComponent(
      `مرحباً، أرغب في تفعيل ${planObj.title} (${planObj.priceLabel}) لحسابي (${user.email}) بعد التحويل على فودافون كاش ${PAYMENT_CONFIG.vodafoneCashNumber}.`
    );
    waLink.href = `https://wa.me/${PAYMENT_CONFIG.whatsappPhone}?text=${msg}`;
  }

  const txInput = document.getElementById('paymentTxInput');
  if (txInput) txInput.value = '';

  modal.classList.remove('hidden');
}

function closePlanPaymentModal() {
  document.getElementById('planPaymentModal')?.classList.add('hidden');
}

async function submitPlanPaymentRequest(e) {
  e.preventDefault();
  const user = appState.currentUser;
  if (!user || !db) return;

  const planKey = appState.selectedPlanKey || 'pro';
  const planObj = PLANS_CATALOG[planKey] || PLANS_CATALOG.pro;
  const txInput = document.getElementById('paymentTxInput');
  const txRef = txInput ? txInput.value.trim() : '';

  if (!txRef || txRef.length < 4) {
    showToast('أدخل رقم العملية أو رقم المحفظة المحوّل منها أولاً.');
    return;
  }

  try {
    await firestoreFns.addDoc(firestoreFns.collection(db, 'plan_payments'), {
      userUid: user.uid,
      userName: user.name,
      userEmail: user.email,
      userRole: user.role,
      planKey: planObj.key,
      planTitle: planObj.title,
      planPrice: planObj.priceLabel,
      walletTarget: PAYMENT_CONFIG.vodafoneCashNumber,
      txRef,
      status: 'pending_verification',
      createdAt: firestoreFns.serverTimestamp()
    });

    await firestoreFns.setDoc(
      firestoreFns.doc(db, 'users', user.uid),
      {
        requestedPlan: planObj.key,
        planStatus: 'pending_payment',
        paymentTxRef: txRef,
        updatedAt: firestoreFns.serverTimestamp()
      },
      { merge: true }
    );

    appState.currentUser.requestedPlan = planObj.key;
    appState.currentUser.planStatus = 'pending_payment';
    appState.currentUser.paymentTxRef = txRef;

    updateHeaderForLoggedUser();
    if (user.role === 'employer') {
      openRoleDashboard();
    }

    closePlanPaymentModal();
    showToast(`تم تسجيل طلب ${planObj.title} وبانتظار تأكيد الدفع على ${PAYMENT_CONFIG.vodafoneCashNumber} لفتح الباقة.`);
  } catch (err) {
    console.error('Payment request error:', err);
    showToast('تعذر إرسال بيانات الدفع.');
  }
}

async function unlockRequestedPlanAfterPayment() {
  const user = appState.currentUser;
  if (!user || !db) return;

  const targetPlanKey = user.requestedPlan || appState.selectedPlanKey || 'pro';
  const planObj = PLANS_CATALOG[targetPlanKey] || PLANS_CATALOG.pro;

  try {
    await firestoreFns.setDoc(
      firestoreFns.doc(db, 'users', user.uid),
      {
        plan: planObj.key,
        planStatus: 'active',
        verified: true,
        planActivatedAt: firestoreFns.serverTimestamp(),
        updatedAt: firestoreFns.serverTimestamp()
      },
      { merge: true }
    );

    appState.currentUser.plan = planObj.key;
    appState.currentUser.planStatus = 'active';
    appState.currentUser.verified = true;

    updateHeaderForLoggedUser();
    if (user.role === 'employer') {
      openRoleDashboard();
    }
    closePlanPaymentModal();
    showToast(`تم تأكيد الدفع وفتح ${planObj.title} بنجاح!`);
  } catch (err) {
    console.error(err);
    showToast('تعذر فتح الباقة.');
  }
}

async function upgradeToProPlan(planKey = 'pro') {
  openPlanPaymentModal(planKey);
}

// =====================================================
// Contact Form
// =====================================================

async function handleContactSubmit(e) {
  e.preventDefault();
  const inputs = e.target.querySelectorAll('input, textarea');

  const message = {
    name: inputs[0].value.trim(),
    contact: inputs[1].value.trim(),
    message: inputs[2].value.trim(),
    createdAt: firestoreFns.serverTimestamp()
  };

  try {
    if (!firebaseReady) {
      showToast('قاعدة البيانات غير متصلة.');
      return;
    }
    await firestoreFns.addDoc(firestoreFns.collection(db, 'contacts'), message);
    e.target.reset();
    showToast('تم إرسال رسالتك بنجاح.');
  } catch (error) {
    showToast('تعذر إرسال الرسالة.');
  }
}

// =====================================================
// Toast & Escape HTML
// =====================================================

function showToast(message) {
  const toast = document.getElementById('toastNotification');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3200);
}

function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// =====================================================
// Expose HTML Functions
// =====================================================

Object.assign(window, {
  navigateTo,
  toggleMobileNav,
  toggleSettingsDropdown,
  closeSettingsDropdown,
  openSettingsModal,
  closeSettingsModal,
  previewSettingsAvatar,
  saveAccountSettings,
  handleFilePreview,
  handleHeroSearch,
  filterByCategory,
  applySidebarFilters,
  resetAllFilters,
  openAuthModal,
  closeAuthModal,
  switchAuthTab,
  toggleRoleRegisterFields,
  handleAuthSubmit,
  verifyEmployerOtp,
  resendEmployerOtp,
  updateHeaderForLoggedUser,
  openRoleDashboard,
  logoutUser,
  saveWorkerProfile,
  renderWorkerDashboardFeed,
  applyToJob,
  publishNewJob,
  renderEmployerJobsList,
  viewJobApplications,
  acceptApplicantAndOpenChat,
  updateApplicationStatus,
  openApplicantsForJob,
  openApplicantsList,
  openWorkerProfileModal,
  closeWorkerProfileModal,
  startDirectChatWithWorker,
  openChatByAppId,
  openChatModal,
  closeChatModal,
  blockChatById,
  blockActiveChat,
  sendChatMessage,
  deleteJob,
  openPlanPaymentModal,
  closePlanPaymentModal,
  submitPlanPaymentRequest,
  unlockRequestedPlanAfterPayment,
  upgradeToProPlan,
  handleContactSubmit
});