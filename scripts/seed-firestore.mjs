import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

function readEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    if (name === 'SEED_PASSWORD') {
      return '11111111';
    }
    throw new Error(`Env ${name} belum diisi. Jalankan dengan node --env-file=.env scripts/seed-firestore.mjs`);
  }
  return value;
}

const IS_DRY_RUN = process.argv.includes('--dry-run');
const SEED_PASSWORD = IS_DRY_RUN
  ? (process.env.SEED_PASSWORD?.trim() || 'DRY_RUN_PLACEHOLDER')
  : readEnv('SEED_PASSWORD');

/**
 * Format NIM tetap 14 karakter (Char(14)):
 * [6 digit tetap: 240601][2 digit angkatan][3 digit jalur masuk][3 digit nomor absen dalam angkatan]
 * Contoh praktikan angkatan 24: 24060124130101
 * Contoh asprak angkatan 23   : 24060123130101
 */
function formatNim(angkatan, jalurMasuk, nomorAbsen) {
  const angkatanPart = String(angkatan).padStart(2, '0');
  const jalurPart = String(jalurMasuk).padStart(3, '0');
  const absenPart = String(nomorAbsen).padStart(3, '0');
  const nim = `240601${angkatanPart}${jalurPart}${absenPart}`;

  if (nim.length !== 14) {
    throw new Error(`NIM ${nim} harus tepat 14 karakter.`);
  }
  return nim;
}

const JALUR_RANGES = {
  '120': { min: 1, max: 55 },
  '130': { min: 56, max: 122 },
  '140': { min: 123, max: 202 },
};

const SEED_ASPRAK = [
  {
    key: 'al',
    email: 'asprak.al@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Al Rivaldi',
    role: 'assistant',
    angkatan: 22,
    jalurMasuk: '120',
    nomorAbsen: 1,
    identifier: formatNim(22, '120', 1), // 24060122120001
  },
  {
    key: 'qila',
    email: 'asprak.qila@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Qila Azzahra',
    role: 'assistant',
    angkatan: 22,
    jalurMasuk: '130',
    nomorAbsen: 56,
    identifier: formatNim(22, '130', 56), // 24060122130056
  },
  {
    key: 'galang',
    email: 'asprak.galang@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Galang Bintang',
    role: 'assistant',
    angkatan: 22,
    jalurMasuk: '140',
    nomorAbsen: 123,
    identifier: formatNim(22, '140', 123), // 24060122140123
  },
  {
    key: 'abhi',
    email: 'asprak.abhi@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Anintya Abhi',
    role: 'assistant',
    angkatan: 23,
    jalurMasuk: '130',
    nomorAbsen: 101,
    identifier: formatNim(23, '130', 101), // 24060123130101
  },
  {
    key: 'raka',
    email: 'asprak.raka@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Raka Pratama',
    role: 'assistant',
    angkatan: 23,
    jalurMasuk: '120',
    nomorAbsen: 12,
    identifier: formatNim(23, '120', 12), // 24060123120012
  },
  {
    key: 'nadia',
    email: 'asprak.nadia@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Nadia Kusuma',
    role: 'assistant',
    angkatan: 23,
    jalurMasuk: '140',
    nomorAbsen: 145,
    identifier: formatNim(23, '140', 145), // 24060123140145
  },
];

// 90 Praktikan konkret (tanpa gabungan angkatan dalam satu lab):
// - 54 praktikan angkatan 24 (jalur 120: 001..018, jalur 130: 056..073, jalur 140: 123..140) -> 3 lab @ 18 praktikan
// - 36 praktikan angkatan 25 (jalur 120: 001..012, jalur 130: 056..067, jalur 140: 123..134) -> 2 lab @ 18 praktikan
// Total pengguna: 6 Asprak + 90 Praktikan = 96 data pengguna (rentang 50 - 100)
const STUDENT_PROFILES_24 = [
  ['Wawan Sumanto', '130'],
  ['Siti Rahmawati', '120'],
  ['Bagas Saputra', '140'],
  ['Dewi Lestari', '130'],
  ['Fajar Nugroho', '120'],
  ['Intan Permata', '130'],
  ['Dimas Prasetyo', '140'],
  ['Aulia Maharani', '120'],
  ['Rizky Ramadhan', '130'],
  ['Putri Wulandari', '140'],
  ['Hendra Wijaya', '120'],
  ['Nabila Khairunnisa', '130'],
  ['Yoga Pangestu', '140'],
  ['Tari Melati', '120'],
  ['Ilham Firmansyah', '130'],
  ['Citra Ayuningtyas', '140'],
  ['Bayu Setiawan', '120'],
  ['Larissa Anggraini', '130'],
  ['Rendra Mahendra', '140'],
  ['Salma Salsabila', '120'],
  ['Kevin Kurniawan', '130'],
  ['Dinda Puspita', '140'],
  ['Aditya Fauzan', '120'],
  ['Maya Kartika', '130'],
  ['Taufik Hidayat', '140'],
  ['Zahra Amalia', '120'],
  ['Naufal Hakim', '130'],
  ['Vina Oktaviani', '140'],
  ['Farhan Akbar', '120'],
  ['Rania Safitri', '130'],
  ['Gilang Perdana', '140'],
  ['Anisa Fitriani', '120'],
  ['Arif Budiman', '130'],
  ['Sekar Ayu', '140'],
  ['Irfan Maulana', '120'],
  ['Melisa Gunawan', '130'],
  ['Daffa Pratama', '140'],
  ['Kania Pratiwi', '120'],
  ['Zaki Mubaraq', '130'],
  ['Salsa Nabila', '140'],
  ['Bima Santoso', '120'],
  ['Febriana Putri', '130'],
  ['Raditya Putra', '140'],
  ['Alifia Rahma', '120'],
  ['Reza Pahlevi', '130'],
  ['Novianti Dewi', '140'],
  ['Eko Susanto', '120'],
  ['Tiara Kusuma', '130'],
  ['Galih Permana', '140'],
  ['Hanifah Azzahra', '120'],
  ['Pandu Wibowo', '130'],
  ['Amira Syifa', '140'],
  ['Cahyo Utomo', '120'],
  ['Yuliana Sari', '130'],
];

const STUDENT_PROFILES_25 = [
  ['Arya Dwi Putra', '120'],
  ['Kirana Larasati', '130'],
  ['Fikri Haikal', '140'],
  ['Shafa Azzahra', '120'],
  ['Damar Wicaksono', '130'],
  ['Talitha Zahrani', '140'],
  ['Rafi Alfarizi', '120'],
  ['Naila Syakira', '130'],
  ['Teguh Prasetya', '140'],
  ['Alya Nurhaliza', '120'],
  ['Hafiz Ramadhan', '130'],
  ['Celine Angelica', '140'],
  ['Muhammad Faris', '120'],
  ['Bunga Cahyani', '130'],
  ['Yusuf Mawardi', '140'],
  ['Nadira Maharani', '120'],
  ['Akmal Zulfikar', '130'],
  ['Vania Putri', '140'],
  ['Rivaldi Pratama', '120'],
  ['Syifa Khoirunnisa', '130'],
  ['Naufal Azizi', '140'],
  ['Khansa Maulida', '120'],
  ['Bagus Prakoso', '130'],
  ['Aurelia Jasmine', '140'],
  ['Rasyid Ridho', '120'],
  ['Cinta Permatasari', '130'],
  ['Fadel Muhammad', '140'],
  ['Kayla Renata', '120'],
  ['Sultan Alamsyah', '130'],
  ['Nadine Aurelia', '140'],
  ['Iqbal Maulana', '120'],
  ['Zalfa Nuraini', '130'],
  ['Hanif Hidayat', '140'],
  ['Clarissa Tanuwijaya', '120'],
  ['Aldi Kurnia', '130'],
  ['Mutiara Sani', '140'],
];

function buildStudentsForAngkatan(angkatan, profiles) {
  const nextAbsenByJalur = {
    '120': JALUR_RANGES['120'].min,
    '130': JALUR_RANGES['130'].min,
    '140': JALUR_RANGES['140'].min,
  };

  return profiles.map(([displayName, jalurMasuk]) => {
    const nomorAbsen = nextAbsenByJalur[jalurMasuk];
    if (nomorAbsen === undefined) {
      throw new Error(`Jalur masuk tidak dikenal: ${jalurMasuk}`);
    }
    nextAbsenByJalur[jalurMasuk] += 1;
    const absenStr = String(nomorAbsen).padStart(3, '0');
    const nim = formatNim(angkatan, jalurMasuk, nomorAbsen);
    return {
      email: `praktikan${angkatan}.${absenStr}@praktikum.ac.id`,
      password: SEED_PASSWORD,
      displayName,
      role: 'student',
      angkatan,
      jalurMasuk,
      nomorAbsen,
      identifier: nim,
    };
  });
}

const SEED_STUDENTS = [
  ...buildStudentsForAngkatan(24, STUDENT_PROFILES_24),
  ...buildStudentsForAngkatan(25, STUDENT_PROFILES_25),
];

const SEED_ASLAB = [
  {
    key: 'aslab1',
    email: 'aslab1@praktikum.ac.id',
    password: SEED_PASSWORD,
    displayName: 'Asisten Laboratorium',
    role: 'aslab',
    identifier: 'ASLAB-001',
  },
];

const SEED_ACCOUNTS = [...SEED_ASLAB, ...SEED_ASPRAK, ...SEED_STUDENTS];

const SEED_LABS = [
  {
    id: 'lab-informatika-a',
    name: 'Lab Informatika A',
    building: 'Gedung E FSM UNDIP',
    floor: 2,
    capacity: 32,
    roomCode: 'E201',
    courseId: 'IF205',
    courseName: 'Sistem Operasi',
    latitude: -7.0482375,
    longitude: 110.440765625,
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 5000,
    isActive: true,
  },
  {
    id: 'lab-informatika-b',
    name: 'Lab Informatika B',
    building: 'Gedung E FSM UNDIP',
    floor: 2,
    capacity: 32,
    roomCode: 'E202',
    courseId: 'IF101',
    courseName: 'Dasar Pemrograman',
    latitude: -7.0482375,
    longitude: 110.440765625,
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 5000,
    isActive: true,
  },
  {
    id: 'lab-informatika-c',
    name: 'Lab Informatika C',
    building: 'Gedung E FSM UNDIP',
    floor: 2,
    capacity: 32,
    roomCode: 'E203',
    courseId: 'IF102',
    courseName: 'Dasar Pemrograman',
    latitude: -7.0482375,
    longitude: 110.440765625,
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 5000,
    isActive: true,
  },
  {
    id: 'lab-informatika-d',
    name: 'Lab Informatika D',
    building: 'Gedung E FSM UNDIP',
    floor: 2,
    capacity: 32,
    roomCode: 'E204',
    courseId: 'IF201',
    courseName: 'Struktur Data',
    latitude: -7.0482375,
    longitude: 110.440765625,
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 5000,
    isActive: true,
  },
  {
    id: 'dekanat-fsm',
    name: 'Lab AP (Dekanat FSM UNDIP)',
    building: 'Gedung Dekanat FSM UNDIP',
    floor: null,
    capacity: 32,
    roomCode: 'DEK-AP',
    courseId: 'IF203',
    courseName: 'Basis Data',
    latitude: -7.0490375,
    longitude: 110.441484375,
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 5000,
    isActive: true,
  },
];

// Distribusi 5 lab praktikum (tanpa gabungan angkatan praktikan & pasangan asprak seangkatan):
// - Setiap lab memiliki tepat 2 asprak dengan angkatan SAMA & 18 praktikan dari 1 angkatan yang sama
// - Pasangan Asprak Angkatan 22: (Al & Qila), (Al & Galang), (Qila & Galang)
// - Pasangan Asprak Angkatan 23: (Abhi & Raka), (Abhi & Nadia)
// - Daspro A1 (Al, Qila) dan Daspro A2 (Abhi, Raka) tidak memiliki asprak yang sama
const SEED_PRACTICUM_COURSES = [
  {
    courseName: 'Dasar Pemrograman',
    className: 'A1',
    labId: 'lab-informatika-b',
    lab: 'Lab Informatika B',
    asprakKeys: ['al', 'qila'], // keduanya angkatan 22
    studentRange: [0, 18], // 18 praktikan murni angkatan 24
  },
  {
    courseName: 'Dasar Pemrograman',
    className: 'A2',
    labId: 'lab-informatika-c',
    lab: 'Lab Informatika C',
    asprakKeys: ['abhi', 'raka'], // keduanya angkatan 23
    studentRange: [18, 36], // 18 praktikan murni angkatan 24
  },
  {
    courseName: 'Struktur Data',
    className: 'B1',
    labId: 'lab-informatika-d',
    lab: 'Lab Informatika D',
    asprakKeys: ['al', 'galang'], // keduanya angkatan 22
    studentRange: [36, 54], // 18 praktikan murni angkatan 24
  },
  {
    courseName: 'Basis Data',
    className: 'B2',
    labId: 'dekanat-fsm',
    lab: 'Lab AP (Dekanat FSM UNDIP)',
    asprakKeys: ['qila', 'galang'], // keduanya angkatan 22
    studentRange: [54, 72], // 18 praktikan murni angkatan 25
  },
  {
    courseName: 'Sistem Operasi',
    className: 'A1',
    labId: 'lab-informatika-a',
    lab: 'Lab Informatika A',
    asprakKeys: ['abhi', 'nadia'], // keduanya angkatan 23
    studentRange: [72, 90], // 18 praktikan murni angkatan 25
  },
];

function assertSeedDatasetIntegrity() {
  const identifierSet = new Set();
  const absenPerAngkatan = new Map();

  for (const acc of SEED_ACCOUNTS) {
    if (acc.role === 'aslab') {
      if (typeof acc.identifier !== 'string' || acc.identifier.trim().length < 3) {
        throw new Error(`Kode aslab invalid untuk ${acc.displayName}: ${acc.identifier}`);
      }
      if (identifierSet.has(acc.identifier)) {
        throw new Error(`Identifier duplikat ditemukan di seeder: ${acc.identifier}`);
      }
      identifierSet.add(acc.identifier);
      continue;
    }

    if (typeof acc.identifier !== 'string' || acc.identifier.length !== 14) {
      throw new Error(`NIM invalid untuk ${acc.displayName}: ${acc.identifier}`);
    }
    if (!acc.identifier.startsWith('240601')) {
      throw new Error(`Prefix NIM harus 240601 untuk ${acc.displayName}: ${acc.identifier}`);
    }
    if (identifierSet.has(acc.identifier)) {
      throw new Error(`NIM duplikat ditemukan di seeder: ${acc.identifier}`);
    }
    identifierSet.add(acc.identifier);

    const range = JALUR_RANGES[acc.jalurMasuk];
    if (!range || acc.nomorAbsen < range.min || acc.nomorAbsen > range.max) {
      throw new Error(
        `Nomor absen ${acc.nomorAbsen} di luar rentang jalur ${acc.jalurMasuk} untuk ${acc.displayName} (${acc.identifier}).`,
      );
    }

    if (!absenPerAngkatan.has(acc.angkatan)) {
      absenPerAngkatan.set(acc.angkatan, new Set());
    }
    const angkatanAbsenSet = absenPerAngkatan.get(acc.angkatan);
    if (angkatanAbsenSet.has(acc.nomorAbsen)) {
      throw new Error(`Nomor absen duplikat (${acc.nomorAbsen}) pada angkatan ${acc.angkatan}.`);
    }
    angkatanAbsenSet.add(acc.nomorAbsen);
  }

  const asprakByKey = new Map(SEED_ASPRAK.map((a) => [a.key, a]));
  const pairSet = new Set();
  const courseAsprakMap = new Map();

  for (const cls of SEED_PRACTICUM_COURSES) {
    if (cls.asprakKeys.length !== 2) {
      throw new Error(`Kelas ${cls.courseName} ${cls.className} harus dipegang tepat 2 asprak.`);
    }
    const pairKey = [...cls.asprakKeys].sort().join('+');
    if (pairSet.has(pairKey)) {
      throw new Error(`Pasangan asprak berulang di seeder: ${pairKey}`);
    }
    pairSet.add(pairKey);

    const asprakAngkatanSet = new Set(cls.asprakKeys.map((k) => asprakByKey.get(k).angkatan));
    if (asprakAngkatanSet.size !== 1) {
      throw new Error(
        `Pasangan asprak di kelas ${cls.courseName} ${cls.className} harus berada pada angkatan yang sama (${[...asprakAngkatanSet].join(', ')}).`,
      );
    }

    if (!courseAsprakMap.has(cls.courseName)) {
      courseAsprakMap.set(cls.courseName, new Set());
    }
    const courseSet = courseAsprakMap.get(cls.courseName);
    for (const k of cls.asprakKeys) {
      if (courseSet.has(k)) {
        throw new Error(`Asprak ${k} mengasprak mata kuliah sama (${cls.courseName}) di kelas berbeda.`);
      }
      courseSet.add(k);
    }

    const [startIdx, endIdx] = cls.studentRange;
    const classStudents = SEED_STUDENTS.slice(startIdx, endIdx);
    const angkatanSet = new Set(classStudents.map((s) => s.angkatan));
    if (angkatanSet.size !== 1) {
      throw new Error(
        `Kelas ${cls.courseName} ${cls.className} harus berisi 1 angkatan praktikan tanpa gabungan (${[...angkatanSet].join(', ')}).`,
      );
    }

    for (const k of cls.asprakKeys) {
      const asprak = asprakByKey.get(k);
      for (const student of classStudents) {
        if (asprak.angkatan > student.angkatan - 1) {
          throw new Error(
            `Angkatan asprak ${asprak.displayName} (${asprak.angkatan}) tidak >= 1 tahun di atas praktikan ${student.displayName} (${student.angkatan}).`,
          );
        }
      }
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ensureAccount(auth, db, account) {
  let credential;
  let status = 'created';

  try {
    credential = await signInWithEmailAndPassword(auth, account.email, account.password);
    status = 'existing';
  } catch (error) {
    if (
      error?.code === 'auth/user-not-found' ||
      error?.code === 'auth/invalid-credential' ||
      error?.code === 'auth/wrong-password'
    ) {
      credential = await createUserWithEmailAndPassword(auth, account.email, account.password);
      status = 'created';
    } else {
      throw error;
    }
  }

  const uid = credential.user.uid;
  const tokenEmail = credential.user.email ?? account.email;
  const userRef = doc(db, 'users', uid);
  const existingProfile = await getDoc(userRef);

  if (!existingProfile.exists()) {
    await setDoc(userRef, {
      uid,
      displayName: account.displayName,
      email: tokenEmail,
      role: account.role,
      identifier: account.identifier,
      createdAt: serverTimestamp(),
    });
  } else {
    const data = existingProfile.data();
    if (data.displayName !== account.displayName || data.identifier !== account.identifier) {
      await updateDoc(userRef, {
        displayName: account.displayName,
        identifier: account.identifier,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await signOut(auth);
  return { ...account, uid, status };
}

async function ensureAccountWithRetry(auth, db, account, retries = 5) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await ensureAccount(auth, db, account);
      await sleep(40);
      return res;
    } catch (error) {
      if (error?.code === 'auth/too-many-requests' && attempt < retries) {
        const waitSec = attempt * 3;
        console.warn(`[Rate limit Auth] Menunggu ${waitSec} detik sebelum mencoba ulang ${account.email}...`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw error;
    }
  }
}

function nextWeekdayAt(baseDate, daysAhead, hour) {
  const target = new Date(baseDate);
  target.setDate(target.getDate() + daysAhead);
  while (target.getDay() === 0 || target.getDay() === 6) {
    target.setDate(target.getDate() + 1);
  }
  target.setHours(hour, 0, 0, 0);
  return target;
}

function buildSessionBlueprints(course, index, approxServerNowMs) {
  const p3Start = nextWeekdayAt(new Date(approxServerNowMs), index + 1, 8);
  const p3End = new Date(p3Start.getTime() + 2 * 60 * 60 * 1000);
  const p4Start = nextWeekdayAt(new Date(approxServerNowMs), index + 8, 10);
  const p4End = new Date(p4Start.getTime() + 2 * 60 * 60 * 1000);

  return [
    {
      title: `Pertemuan 1 - Pengenalan ${course.courseName} (${course.className})`,
      targetStatus: 'closed',
      startsAt: new Date(approxServerNowMs - 90 * 1000),
      endsAt: new Date(approxServerNowMs + 2 * 60 * 60 * 1000),
      seedAttendanceIndices: [0, 1, 2, 3, 4, 5],
    },
    {
      title: `Pertemuan 2 - Praktik Modul 1 ${course.courseName} (${course.className})`,
      targetStatus: 'open',
      startsAt: new Date(approxServerNowMs - 60 * 1000),
      endsAt: new Date(approxServerNowMs + 2 * 60 * 60 * 1000),
      // Sisakan index 0 (mis. Wawan Sumanto di Daspro A1) belum presensi agar bisa uji scan QR live.
      seedAttendanceIndices: [1, 2, 3],
    },
    {
      title: `Pertemuan 3 - Studi Kasus ${course.courseName} (${course.className})`,
      targetStatus: 'scheduled',
      startsAt: p3Start,
      endsAt: p3End,
      seedAttendanceIndices: [],
    },
    {
      title: `Pertemuan 4 - Responsi ${course.courseName} (${course.className})`,
      targetStatus: 'scheduled',
      startsAt: p4Start,
      endsAt: p4End,
      seedAttendanceIndices: [],
    },
  ];
}

function buildDryRunSummary() {
  const asprakByKey = new Map(SEED_ASPRAK.map((a) => [a.key, a]));
  const classesSummary = SEED_PRACTICUM_COURSES.map((cls, idx) => {
    const [startIdx, endIdx] = cls.studentRange;
    const students = SEED_STUDENTS.slice(startIdx, endIdx);
    const aspraks = cls.asprakKeys.map((k) => {
      const a = asprakByKey.get(k);
      return `${a.displayName} (${a.identifier})`;
    });
    const blueprints = buildSessionBlueprints(cls, idx, Date.now());
    const sampleAttendance = blueprints.reduce(
      (sum, item) => sum + item.seedAttendanceIndices.length,
      0,
    );
    return {
      mataKuliah: cls.courseName,
      kelas: cls.className,
      lab: cls.lab,
      angkatanAsprak: asprakByKey.get(cls.asprakKeys[0])?.angkatan,
      angkatanPraktikan: students[0]?.angkatan,
      jumlahPraktikan: students.length,
      jumlahSesi: blueprints.length,
      presensiAwal: sampleAttendance,
      asprak: aspraks.join(' & '),
    };
  });

  const totalSessions = classesSummary.reduce((sum, item) => sum + item.jumlahSesi, 0);
  const totalSampleAttendance = classesSummary.reduce((sum, item) => sum + item.presensiAwal, 0);

  return {
    totalUsers: SEED_ACCOUNTS.length,
    totalAslab: SEED_ASLAB.length,
    totalAsprak: SEED_ASPRAK.length,
    totalPraktikan: SEED_STUDENTS.length,
    totalLabs: SEED_LABS.length,
    totalClasses: SEED_PRACTICUM_COURSES.length,
    totalSessions,
    totalSampleAttendance,
    classesSummary,
  };
}

async function main() {
  assertSeedDatasetIntegrity();

  const isDryRun = process.argv.includes('--dry-run');
  if (isDryRun) {
    const summary = buildDryRunSummary();
    console.log('=== DRY RUN VERIFIKASI SEEDER ===');
    console.log(
      `Total Akun: ${summary.totalUsers} (${summary.totalAslab} Aslab, ${summary.totalAsprak} Asprak, ${summary.totalPraktikan} Praktikan)`,
    );
    console.log(
      `Total Lab Fisik: ${summary.totalLabs}, Total Kelas: ${summary.totalClasses}, Total Sesi: ${summary.totalSessions}, Presensi Awal: ${summary.totalSampleAttendance}`,
    );
    console.log('\n=== CONTOH AKUN ASPRAK (CHAR 14) ===');
    console.table(
      SEED_ASPRAK.map(({ displayName, angkatan, identifier, email }) => ({
        displayName,
        angkatan,
        nim: identifier,
        panjangNim: identifier.length,
        email,
      })),
    );
    console.log('\n=== CONTOH 10 AKUN PRAKTIKAN PERTAMA (CHAR 14) ===');
    console.table(
      SEED_STUDENTS.slice(0, 10).map(({ displayName, angkatan, identifier, email }) => ({
        displayName,
        angkatan,
        nim: identifier,
        panjangNim: identifier.length,
        email,
      })),
    );
    console.log(`\n=== RINGKASAN PEMBAGIAN ${SEED_PRACTICUM_COURSES.length} LAB PRAKTIKUM ===`);
    console.table(summary.classesSummary);
    return;
  }

  const firebaseConfig = {
    apiKey: readEnv('EXPO_PUBLIC_FIREBASE_API_KEY'),
    authDomain: readEnv('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN'),
    projectId: readEnv('EXPO_PUBLIC_FIREBASE_PROJECT_ID'),
    storageBucket: readEnv('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: readEnv('EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID'),
    appId: readEnv('EXPO_PUBLIC_FIREBASE_APP_ID'),
  };

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);

  try {
    console.log(
      `1. Membuat / memverifikasi ${SEED_ACCOUNTS.length} akun (${SEED_ASLAB.length} Aslab, ${SEED_ASPRAK.length} Asprak, ${SEED_STUDENTS.length} Praktikan)...`,
    );
    const seededAccounts = [];
    for (const account of SEED_ACCOUNTS) {
      const seeded = await ensureAccountWithRetry(auth, db, account);
      seededAccounts.push(seeded);
    }

    if (process.argv.includes('--users-only')) {
      console.log(`\nBerhasil mengisi kembali koleksi users sebanyak ${seededAccounts.length} akun.`);
      await terminate(db);
      return;
    }

    const aslabs = seededAccounts.filter((acc) => acc.role === 'aslab');
    const assistants = seededAccounts.filter((acc) => acc.role === 'assistant');
    const students = seededAccounts.filter((acc) => acc.role === 'student');
    const assistantByKey = new Map(assistants.map((a) => [a.key, a]));
    const primaryAslab = aslabs[0];

    await signInWithEmailAndPassword(auth, primaryAslab.email, primaryAslab.password);

    console.log(`2. Membuat / memverifikasi ${SEED_LABS.length} master data laboratorium (koleksi labs)...`);
    const labById = new Map(SEED_LABS.map((lab) => [lab.id, lab]));
    for (const lab of SEED_LABS) {
      const labRef = doc(db, 'labs', lab.id);
      const existingLab = await getDoc(labRef);
      const labConfigPayload = {
        id: lab.id,
        name: lab.name,
        building: lab.building,
        floor: lab.floor,
        capacity: lab.capacity,
        roomCode: lab.roomCode,
        courseId: lab.courseId,
        courseName: lab.courseName,
        latitude: lab.latitude,
        longitude: lab.longitude,
        radiusMeters: lab.radiusMeters,
        defaultGracePeriodMinutes: lab.defaultGracePeriodMinutes,
        defaultFineAmount: lab.defaultFineAmount,
        managedBy: existingLab.exists()
          ? (existingLab.data().managedBy ?? primaryAslab.uid)
          : primaryAslab.uid,
        updatedAt: serverTimestamp(),
      };

      if (!existingLab.exists()) {
        await setDoc(labRef, {
          ...labConfigPayload,
          isActive: true,
          createdBy: primaryAslab.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        await updateDoc(labRef, labConfigPayload);
        if (existingLab.data().isActive !== true) {
          await updateDoc(labRef, {
            isActive: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    const firstLabSnap = await getDoc(doc(db, 'labs', SEED_LABS[0].id));
    const serverNowMs = firstLabSnap.data()?.updatedAt?.toMillis?.() ?? Date.now();
    const serverClockOffsetMs = serverNowMs - Date.now();
    const approxServerNow = () => Date.now() + serverClockOffsetMs;

    await signOut(auth);

    const seededClasses = [];
    console.log(`3. Membuat / memverifikasi ${SEED_PRACTICUM_COURSES.length} kelas praktikum beserta praktikan, labMembers, 4 sesi/kelas, & presensi awal...`);

    for (let index = 0; index < SEED_PRACTICUM_COURSES.length; index += 1) {
      const course = SEED_PRACTICUM_COURSES[index];
      const classAssistants = course.asprakKeys.map((key) => assistantByKey.get(key));
      const leadAssistant = classAssistants[0];
      const classAssistantIds = classAssistants.map((a) => a.uid);

      const [startIdx, endIdx] = course.studentRange;
      const classStudents = students.slice(startIdx, endIdx);
      const classStudentNims = classStudents.map((s) => s.identifier);

      await signInWithEmailAndPassword(auth, primaryAslab.email, primaryAslab.password);

      const existingClassesSnap = await getDocs(
        query(collection(db, 'classes'), where('assistantIds', 'array-contains', leadAssistant.uid)),
      );
      const existing = existingClassesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .find(
          (d) =>
            d.archived !== true &&
            d.practicumName === course.courseName &&
            d.className === course.className,
        );

      let classId = existing?.id;
      let classState = 'existing';

      if (!classId) {
        const docRef = await addDoc(collection(db, 'classes'), {
          practicumName: course.courseName,
          className: course.className,
          lab: course.lab,
          labId: course.labId,
          assistantIds: classAssistantIds,
          memberUids: classStudentNims,
          createdBy: primaryAslab.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        classId = docRef.id;
        classState = 'created';
      } else if (existing.labId !== course.labId) {
        await updateDoc(doc(db, 'classes', classId), {
          labId: course.labId,
          lab: course.lab,
          updatedAt: serverTimestamp(),
        });
      }

      const labMemberBatch = writeBatch(db);
      let hasLabMemberOps = false;
      for (const asprak of classAssistants) {
        const lmId = `${course.labId}_asprak_${asprak.identifier.toLowerCase().replace(/\//g, '~')}`;
        const lmRef = doc(db, 'labMembers', lmId);
        if (!(await getDoc(lmRef)).exists()) {
          labMemberBatch.set(lmRef, {
            id: lmId,
            role: 'asprak',
            identifier: asprak.identifier,
            displayName: asprak.displayName,
            labId: course.labId,
            createdBy: primaryAslab.uid,
            createdAt: serverTimestamp(),
          });
          hasLabMemberOps = true;
        }
      }
      for (const student of classStudents) {
        const lmId = `${course.labId}_student_${student.identifier.toLowerCase().replace(/\//g, '~')}`;
        const lmRef = doc(db, 'labMembers', lmId);
        if (!(await getDoc(lmRef)).exists()) {
          labMemberBatch.set(lmRef, {
            id: lmId,
            role: 'student',
            identifier: student.identifier,
            displayName: student.displayName,
            labId: course.labId,
            createdBy: primaryAslab.uid,
            createdAt: serverTimestamp(),
          });
          hasLabMemberOps = true;
        }
      }
      if (hasLabMemberOps) {
        await labMemberBatch.commit();
      }

      const memberBatch = writeBatch(db);
      let hasBatchOps = false;
      const missingNims = [];

      for (const student of classStudents) {
        const nimDocRef = doc(db, 'classes', classId, 'members', student.identifier);
        const uidDocRef = doc(db, 'classes', classId, 'members', student.uid);
        const [nimSnap, uidSnap] = await Promise.all([getDoc(nimDocRef), getDoc(uidDocRef)]);

        if (!nimSnap.exists()) {
          memberBatch.set(nimDocRef, {
            userId: student.identifier,
            role: 'student',
            displayName: student.displayName,
            identifier: student.identifier,
            joinedAt: serverTimestamp(),
          });
          missingNims.push(student.identifier);
          if (uidSnap.exists() && student.uid !== student.identifier) {
            memberBatch.delete(uidDocRef);
          }
          hasBatchOps = true;
        } else {
          if (nimSnap.data().displayName !== student.displayName) {
            await updateDoc(nimDocRef, { displayName: student.displayName });
          }
          if (uidSnap.exists() && student.uid !== student.identifier) {
            await deleteDoc(uidDocRef);
          }
        }
      }

      if (missingNims.length > 0) {
        memberBatch.update(doc(db, 'classes', classId), {
          memberUids: arrayUnion(...missingNims),
          updatedAt: serverTimestamp(),
        });
        hasBatchOps = true;
      }

      if (hasBatchOps) {
        await memberBatch.commit();
      }

      await signOut(auth);
      await signInWithEmailAndPassword(auth, leadAssistant.email, leadAssistant.password);

      const existingSessions = await getDocs(
        query(collection(db, 'sessions'), where('classId', '==', classId)),
      );
      const existingByTitle = new Map(
        existingSessions.docs
          .filter((d) => d.data().status !== 'cancelled')
          .map((d) => [d.data().title, d]),
      );
      const labData = labById.get(course.labId) ?? SEED_LABS[0];
      const blueprints = buildSessionBlueprints(course, index, approxServerNow());

      let createdSessionCount = 0;
      let existingSessionCount = 0;
      let seededAttendanceCount = 0;

      for (const blueprint of blueprints) {
        let sessionRef;
        const existingDoc = existingByTitle.get(blueprint.title);
        if (existingDoc) {
          existingSessionCount += 1;
          sessionRef = existingDoc.ref;
        } else {
          sessionRef = await addDoc(collection(db, 'sessions'), {
            classId,
            title: blueprint.title,
            location: labData.name,
            labId: labData.id,
            locationName: labData.name,
            latitude: labData.latitude,
            longitude: labData.longitude,
            radiusMeters: labData.radiusMeters,
            gracePeriodMinutes: labData.defaultGracePeriodMinutes,
            fineAmount: labData.defaultFineAmount,
            startsAt: Timestamp.fromDate(blueprint.startsAt),
            endsAt: Timestamp.fromDate(blueprint.endsAt),
            status: 'scheduled',
            createdBy: leadAssistant.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdSessionCount += 1;
        }

        const currentSessionSnap = await getDoc(sessionRef);
        const currentStatus = currentSessionSnap.data().status;

        if (
          (blueprint.targetStatus === 'open' || blueprint.targetStatus === 'closed') &&
          currentStatus === 'scheduled'
        ) {
          await updateDoc(sessionRef, {
            status: 'open',
            openedBy: leadAssistant.uid,
            openedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (blueprint.seedAttendanceIndices.length > 0) {
          for (const studentIdx of blueprint.seedAttendanceIndices) {
            const student = classStudents[studentIdx];
            if (!student) continue;

            const attendanceId = `${sessionRef.id}_${student.uid}`;
            const attendanceRef = doc(db, 'attendance', attendanceId);
            let attendanceExists = false;
            try {
              const existingAttendance = await getDoc(attendanceRef);
              attendanceExists = existingAttendance.exists();
            } catch {
              attendanceExists = false;
            }

            if (!attendanceExists) {
              await setDoc(attendanceRef, {
                sessionId: sessionRef.id,
                classId,
                studentId: student.uid,
                studentName: student.displayName,
                studentIdentifier: student.identifier,
                attendedAt: serverTimestamp(),
                latitude: labData.latitude,
                longitude: labData.longitude,
                accuracy: 0,
                distanceMeters: 0,
                isWithinRadius: false,
                attendanceMethod: 'assistant_override',
                recordedBy: leadAssistant.uid,
                assistanceReason: 'Data presensi awal seeder untuk verifikasi rekap',
              });
              seededAttendanceCount += 1;
            }
          }
        }

        const updatedSnap = await getDoc(sessionRef);
        if (blueprint.targetStatus === 'closed' && updatedSnap.data().status === 'open') {
          await updateDoc(sessionRef, {
            status: 'closed',
            closedBy: leadAssistant.uid,
            closedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await signOut(auth);

      seededClasses.push({
        classId,
        courseName: course.courseName,
        className: course.className,
        lab: course.lab,
        asprak: classAssistants.map((a) => `${a.displayName} (${a.identifier})`).join(' & '),
        jumlahPraktikan: classStudents.length,
        state: classState,
        sesi: `${createdSessionCount} baru / ${existingSessionCount} ada`,
        presensiAwal: seededAttendanceCount,
      });
    }

    console.log('\n=== RINGKASAN AKUN ASPRAK SEEDED ===');
    console.table(
      assistants.map(({ displayName, angkatan, identifier, email, password, status }) => ({
        displayName,
        angkatan,
        nim: identifier,
        email,
        password,
        status,
      })),
    );

    console.log(`\n=== RINGKASAN PRAKTIKAN SEEDED (TOTAL ${students.length} AKUN, MENAMPILKAN 10 PERTAMA) ===`);
    console.table(
      students.slice(0, 10).map(({ displayName, angkatan, identifier, email, status }) => ({
        displayName,
        angkatan,
        nim: identifier,
        email,
        status,
      })),
    );

    console.log(`\n=== RINGKASAN ${SEED_PRACTICUM_COURSES.length} LAB PRAKTIKUM ===`);
    console.table(seededClasses);
  } finally {
    await terminate(db).catch(() => undefined);
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('Seeder gagal:', error);
    process.exit(1);
  });
