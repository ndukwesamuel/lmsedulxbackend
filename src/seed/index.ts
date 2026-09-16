import { connectDB, disconnectDB } from '../config/db';
import { School } from '../models/School';
import { User } from '../models/User';
import { Class } from '../models/Class';
import { Student } from '../models/Student';
import { Admission, AdmissionStatus } from '../models/Admission';
import { AttendanceLog } from '../models/AttendanceLog';
import { Grade } from '../models/Grade';
import { Notification } from '../models/Notification';
import { Fee } from '../models/Fee';
import { Expense } from '../models/Expense';
import { Announcement } from '../models/Announcement';
import { ReportCard } from '../models/ReportCard';
import { ResultRelease } from '../models/ResultRelease';
import { Counter } from '../models/Counter';
import { hashPassword } from '../utils/auth';
import { toUTCMidnight } from '../utils/date';

const SUBJECTS = ['Mathematics', 'English', 'Basic Science', 'Social Studies'];

// 1x1 transparent PNG — stands in for uploaded passport photos / birth
// certificates so the registration form has realistic sample data.
const SAMPLE_DOC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function sampleRegistration(name: string) {
  const [first] = name.split(' ');
  return {
    dob: new Date(2014, 3, 15),
    gender: 'Male' as const,
    placeOfBirth: 'Lagos',
    nationality: 'Nigerian',
    healthIssues: '',
    residentialAddress: '15 Marina Road, Lagos',
    father: {
      name: `Mr ${first} Sr`,
      profession: 'Engineer',
      lga: 'Eti-Osa',
      nationality: 'Nigerian',
      phone: '08030000001',
      email: `father.${first.toLowerCase()}@example.test`,
    },
    mother: {
      name: `Mrs ${first}`,
      profession: 'Doctor',
      lga: 'Eti-Osa',
      nationality: 'Nigerian',
      phone: '08030000002',
      email: `mother.${first.toLowerCase()}@example.test`,
    },
    guardian: {},
    passportPhoto: SAMPLE_DOC,
    birthCertificate: SAMPLE_DOC,
    submittedAt: new Date(),
  };
}

async function clear() {
  // Bypasses the tenant-scoping plugin (via the raw collection, not the
  // Model query pipeline) deliberately: this is a full wipe-and-reseed of
  // synthetic data across all schools, not a tenant-scoped application query.
  await Promise.all(
    [
      School,
      User,
      Class,
      Student,
      Admission,
      AttendanceLog,
      Grade,
      Notification,
      Fee,
      Expense,
      Announcement,
      ReportCard,
      ResultRelease,
      Counter,
    ].map((m) => m.collection.deleteMany({}))
  );
}

async function seed() {
  await connectDB();
  await clear();

  const school = await School.create({
    name: 'Bright Horizons Academy',
    address: '12 Unity Road, Lagos',
    plan: 'pilot',
    code: 'BHA',
    slug: 'bright-horizons',
  });
  const schoolId = school._id;

  const adminPasswordHash = await hashPassword('AdminPass123!');
  const admin = await User.create({
    schoolId,
    role: 'admin',
    name: 'Amaka Okafor',
    email: 'admin@brighthorizons.test',
    passwordHash: adminPasswordHash,
  });

  const teacherPasswordHash = await hashPassword('TeacherPass123!');
  const teacherNames = [
    'Chinedu Eze',
    'Ngozi Adeyemi',
    'Bola Fashola',
    'Emeka Obi',
    'Fatima Bello',
    'Segun Adewale',
  ];
  const teachers = await Promise.all(
    teacherNames.map((name, i) =>
      User.create({
        schoolId,
        role: 'teacher',
        name,
        email: `teacher${i + 1}@brighthorizons.test`,
        passwordHash: teacherPasswordHash,
      })
    )
  );

  // Class 1 & 2: form teacher only. Class 3 & 4: form teacher plus subject teachers.
  const classA = await Class.create({
    schoolId,
    name: 'JSS1 Gold',
    term: '2026 Term 1',
    formTeacherId: teachers[0]._id,
    subjectTeachers: [],
  });

  const classB = await Class.create({
    schoolId,
    name: 'JSS1 Silver',
    term: '2026 Term 1',
    formTeacherId: teachers[1]._id,
    subjectTeachers: [],
  });

  const classC = await Class.create({
    schoolId,
    name: 'JSS2 Gold',
    term: '2026 Term 1',
    formTeacherId: teachers[2]._id,
    subjectTeachers: [
      { teacherId: teachers[3]._id, subject: SUBJECTS[0] },
      { teacherId: teachers[4]._id, subject: SUBJECTS[1] },
    ],
  });

  const classD = await Class.create({
    schoolId,
    name: 'JSS2 Silver',
    term: '2026 Term 1',
    formTeacherId: teachers[3]._id,
    subjectTeachers: [
      { teacherId: teachers[0]._id, subject: SUBJECTS[2] },
      { teacherId: teachers[5]._id, subject: SUBJECTS[3] },
    ],
  });

  const classes = [classA, classB, classC, classD];

  // Students directly enrolled (no admission trail).
  const directStudents = await Student.create(
    Array.from({ length: 8 }).map((_, i) => ({
      schoolId,
      name: `Student Direct ${i + 1}`,
      dob: new Date(2013, i % 12, (i % 28) + 1),
      classId: classes[i % classes.length]._id,
      isActive: true,
    }))
  );

  // Admissions across every stage, including each exit branch, plus one
  // that has actually reached Active (with a Student record created).
  type Plan = { applicantName: string; path: AdmissionStatus[] };
  const plans: Plan[] = [
    { applicantName: 'Applicant Applied 1', path: ['Applied'] },
    { applicantName: 'Applicant Applied 2', path: ['Applied'] },
    { applicantName: 'Applicant Reviewed 1', path: ['Applied', 'Reviewed'] },
    { applicantName: 'Applicant Interview 1', path: ['Applied', 'Reviewed', 'Interview'] },
    { applicantName: 'Applicant Approved 1', path: ['Applied', 'Reviewed', 'Interview', 'Approved'] },
    {
      applicantName: 'Applicant Registered 1',
      path: ['Applied', 'Reviewed', 'Interview', 'Approved', 'Registered'],
    },
    {
      applicantName: 'Applicant Active 1',
      path: ['Applied', 'Reviewed', 'Interview', 'Approved', 'Registered', 'Active'],
    },
    {
      applicantName: 'Applicant Active 2',
      path: ['Applied', 'Reviewed', 'Interview', 'Approved', 'Registered', 'Active'],
    },
    { applicantName: 'Applicant Rejected 1', path: ['Applied', 'Reviewed', 'Rejected'] },
    { applicantName: 'Applicant NotAdmitted 1', path: ['Applied', 'Reviewed', 'Interview', 'Not Admitted'] },
    { applicantName: 'Applicant Withdrawn Early', path: ['Applied', 'Withdrawn'] },
    { applicantName: 'Applicant Withdrawn Late', path: ['Applied', 'Reviewed', 'Interview', 'Approved', 'Withdrawn'] },
  ];

  const seedYear = new Date().getFullYear();
  let regSeq = 0;
  for (const plan of plans) {
    const now = new Date();
    const statusHistory = plan.path.map((status, idx) => ({
      status,
      changedAt: new Date(now.getTime() - (plan.path.length - idx) * 24 * 60 * 60 * 1000),
      changedBy: admin._id,
    }));
    const finalStatus = plan.path[plan.path.length - 1];

    // Anyone who has reached Registered (or beyond) has a completed
    // registration form and a minted registration number.
    const reachedRegistered = plan.path.includes('Registered');
    let registration: ReturnType<typeof sampleRegistration> & { registrationNumber?: string } | undefined;
    if (reachedRegistered) {
      regSeq += 1;
      registration = {
        ...sampleRegistration(plan.applicantName),
        registrationNumber: `BHA/${seedYear}/${String(regSeq).padStart(4, '0')}`,
      };
    }

    const admission = await Admission.create({
      schoolId,
      applicantName: plan.applicantName,
      status: finalStatus,
      statusHistory,
      registration,
    });

    if (finalStatus === 'Active') {
      await Student.create({
        schoolId,
        name: plan.applicantName,
        dob: new Date(2014, 3, 15),
        classId: classes[Math.floor(Math.random() * classes.length)]._id,
        admissionId: admission._id,
        isActive: true,
      });
    }
  }
  await Counter.findByIdAndUpdate(
    `reg:${schoolId.toString()}:${seedYear}`,
    { $set: { seq: regSeq } },
    { upsert: true }
  );

  // Parent accounts, linked to the first few direct students as guardians —
  // exercises the Phase 2 parent portal (guardianUserId was schema-ready
  // since Phase 1 but never populated until now). Linked before allStudents
  // is fetched below so the in-memory student docs carry guardianUserId.
  const parentPasswordHash = await hashPassword('ParentPass123!');
  const parentNames = ['Uche Nwosu', 'Yetunde Bakare', 'Ibrahim Musa'];
  const parents = await Promise.all(
    parentNames.map((name, i) =>
      User.create({
        schoolId,
        role: 'parent',
        name,
        email: `parent${i + 1}@brighthorizons.test`,
        passwordHash: parentPasswordHash,
      })
    )
  );

  const linkedStudents = directStudents.slice(0, 3);
  await Promise.all(
    linkedStudents.map((student, i) =>
      Student.updateOne({ _id: student._id, schoolId }, { $set: { guardianUserId: parents[i]._id } })
    )
  );

  // A few days of attendance history for classes with a form teacher.
  const allStudents = await Student.find({ schoolId, isActive: true });
  const studentsByClass = new Map<string, typeof allStudents>();
  for (const s of allStudents) {
    const key = s.classId.toString();
    if (!studentsByClass.has(key)) studentsByClass.set(key, []);
    studentsByClass.get(key)!.push(s);
  }

  const ABSENCE_REASONS = ['Sick with flu', 'Family emergency', 'Doctor appointment', 'Travelling with parents'];
  const today = toUTCMidnight(new Date());
  for (let dayOffset = 0; dayOffset < 5; dayOffset++) {
    const date = new Date(today.getTime() - dayOffset * 24 * 60 * 60 * 1000);
    for (const klass of classes) {
      const roster = studentsByClass.get(klass._id.toString()) ?? [];
      for (const student of roster) {
        const present = Math.random() > 0.1;
        await AttendanceLog.create({
          schoolId,
          studentId: student._id,
          classId: klass._id,
          date,
          present,
          comment: present ? undefined : ABSENCE_REASONS[Math.floor(Math.random() * ABSENCE_REASONS.length)],
          markedBy: klass.formTeacherId,
        });
      }
    }
  }

  // Grades for every class across two terms — form-teacher-only classes use
  // a single "General Studies" subject taught by the form teacher; classes
  // with subject teachers use those actual subjects.
  const terms = ['2025 Term 3', '2026 Term 1'];
  for (const klass of classes) {
    const roster = studentsByClass.get(klass._id.toString()) ?? [];
    const subjectAssignments =
      klass.subjectTeachers.length > 0
        ? klass.subjectTeachers
        : [{ teacherId: klass.formTeacherId, subject: 'General Studies' }];

    for (const term of terms) {
      for (const student of roster) {
        for (const { teacherId, subject } of subjectAssignments) {
          const caScore = 20 + Math.floor(Math.random() * 21); // 20-40
          const examScore = 30 + Math.floor(Math.random() * 31); // 30-60
          const total = caScore + examScore;
          await Grade.create({
            schoolId,
            studentId: student._id,
            classId: klass._id,
            subject,
            term,
            caScore,
            examScore,
            enteredBy: teacherId,
          });
          if (student.guardianUserId) {
            await Notification.create({
              schoolId,
              userId: student.guardianUserId,
              type: 'grade_posted',
              message: `${student.name} received ${total} in ${subject} for ${term}.`,
              read: term === terms[0],
            });
          }
        }
      }

      // Conduct rating + teacher comment for the current term only, set by
      // the form teacher — mirrors the report-cards PATCH permission.
      if (term === terms[terms.length - 1]) {
        const CONDUCT: Array<'Excellent' | 'Good' | 'Fair' | 'Needs Improvement'> = [
          'Excellent',
          'Good',
          'Fair',
          'Needs Improvement',
        ];
        for (const student of roster) {
          await ReportCard.create({
            schoolId,
            studentId: student._id,
            classId: klass._id,
            term,
            conductRating: CONDUCT[Math.floor(Math.random() * CONDUCT.length)],
            teacherComment: 'Consistent effort this term; keep it up.',
            teacherCommentBy: klass.formTeacherId,
          });
        }
      }
    }
  }

  // Admin remark on the first linked student's current-term report card, and
  // fee assignment/payment for every active student in the current term.
  const currentTerm = terms[terms.length - 1];
  if (linkedStudents[0]) {
    await ReportCard.updateOne(
      { schoolId, studentId: linkedStudents[0]._id, term: currentTerm },
      { $set: { adminRemark: 'Great overall academic improvement demonstrated this term.', adminRemarkBy: admin._id } }
    );
  }

  const FEE_AMOUNT = 50000;
  for (const student of allStudents) {
    const paid = Math.random();
    const amountPaid = paid > 0.7 ? FEE_AMOUNT : paid > 0.3 ? Math.floor(FEE_AMOUNT * 0.5) : 0;
    await Fee.create({ schoolId, studentId: student._id, term: currentTerm, amountAssigned: FEE_AMOUNT, amountPaid });
  }

  await Expense.create([
    { schoolId, category: 'Supplies', description: 'Textbooks and stationery', amount: 320000, date: today, createdBy: admin._id },
    { schoolId, category: 'Maintenance', description: 'Classroom furniture repair', amount: 150000, date: today, createdBy: admin._id },
    { schoolId, category: 'Utilities', description: 'Electricity and water, Term 1', amount: 210000, date: today, createdBy: admin._id },
  ]);

  const announcement = await Announcement.create({
    schoolId,
    title: 'New Term Resumption',
    message: 'New term resumption date is September 15th. School fees clearance is required prior to entry.',
    createdBy: admin._id,
  });
  for (const parent of parents) {
    await Notification.create({
      schoolId,
      userId: parent._id,
      type: 'announcement',
      message: `${announcement.title}: ${announcement.message}`,
    });
  }

  // Release one class's current-term results to the parent portal, leaving
  // the others unreleased — so the portal shows both states. parent1's child
  // (Student Direct 1) is in JSS1 Gold, so parent1 can see released results;
  // parent2 and parent3 see the "not yet released" state.
  await ResultRelease.create({
    schoolId,
    classId: classA._id,
    term: currentTerm,
    releasedBy: admin._id,
  });

  console.log('Seed complete.');
  console.log(`School: ${school.name} (${schoolId})`);
  console.log(`Admin login: ${admin.email} / AdminPass123! / schoolId=${schoolId}`);
  console.log(`Teacher login (e.g.): ${teachers[0].email} / TeacherPass123! / schoolId=${schoolId}`);
  console.log(`Parent login (e.g.): ${parents[0].email} / ParentPass123! / schoolId=${schoolId}`);
  console.log(`Direct students: ${directStudents.length}, Classes: ${classes.length}, Admissions: ${plans.length}`);
}

// This script wipes and rebuilds every collection (see clear() above) — an
// accidental run against the live database has already happened once,
// regenerating the School ID and every login. It now refuses to run at all
// unless invoked with an explicit --yes-i-want-to-wipe-the-database flag, so
// a bare `npm run seed` (or a slip of a command) can never do it again.
if (!process.argv.includes('--yes-i-want-to-wipe-the-database')) {
  console.error(
    'Refusing to run: this wipes every collection for the school currently in MONGO_URI.\n' +
      'If you really mean to reseed, run:\n' +
      '  npm run seed -- --yes-i-want-to-wipe-the-database'
  );
  process.exit(1);
}

seed()
  .then(() => disconnectDB())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Seed failed:', err);
    return disconnectDB().finally(() => process.exit(1));
  });
