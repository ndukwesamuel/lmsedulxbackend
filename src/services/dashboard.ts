import { Types } from 'mongoose';
import { Admission } from '../models/Admission';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { AttendanceLog } from '../models/AttendanceLog';
import { Grade } from '../models/Grade';
import { Fee } from '../models/Fee';
import { Expense } from '../models/Expense';
import { ResultRelease } from '../models/ResultRelease';
import { toUTCMidnight } from '../utils/date';
import { getGradingScale, letterGrade } from './grading';
import { getCurrentTerm } from './terms';

export async function getDashboardSummary(schoolId: string | Types.ObjectId) {
  const sid = new Types.ObjectId(schoolId);

  const [admissionsByStage, totalActiveStudents, todaysAttendance, studentsPerClassRows, feeTotals, expenseTotal] =
    await Promise.all([
      Admission.aggregate([{ $match: { schoolId: sid } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Student.countDocuments({ schoolId, isActive: true }),
      AttendanceLog.aggregate([
        { $match: { schoolId: sid, date: toUTCMidnight(new Date()) } },
        {
          $group: {
            _id: null,
            totalMarked: { $sum: 1 },
            present: { $sum: { $cond: ['$present', 1, 0] } },
          },
        },
      ]),
      Student.aggregate([
        { $match: { schoolId: sid, isActive: true } },
        { $group: { _id: '$classId', count: { $sum: 1 } } },
        { $lookup: { from: 'classes', localField: '_id', foreignField: '_id', as: 'klass' } },
        { $unwind: '$klass' },
        { $project: { _id: 0, classId: '$_id', name: '$klass.name', count: 1 } },
        { $sort: { name: 1 } },
      ]),
      Fee.aggregate([
        { $match: { schoolId: sid } },
        { $group: { _id: null, totalIncome: { $sum: '$amountPaid' } } },
      ]),
      Expense.aggregate([{ $match: { schoolId: sid } }, { $group: { _id: null, totalExpense: { $sum: '$amount' } } }]),
    ]);

  const stageCounts: Record<string, number> = {};
  admissionsByStage.forEach((row: { _id: string; count: number }) => {
    stageCounts[row._id] = row.count;
  });

  const attendanceRow = todaysAttendance[0] ?? { totalMarked: 0, present: 0 };
  const attendanceRate = attendanceRow.totalMarked > 0 ? attendanceRow.present / attendanceRow.totalMarked : null;

  return {
    admissionsByStage: stageCounts,
    totalActiveStudents,
    todaysAttendance: {
      present: attendanceRow.present,
      totalMarked: attendanceRow.totalMarked,
      rate: attendanceRate,
    },
    studentsPerClass: studentsPerClassRows,
    finance: {
      totalIncome: feeTotals[0]?.totalIncome ?? 0,
      totalExpense: expenseTotal[0]?.totalExpense ?? 0,
    },
  };
}

export async function getTeacherDashboard(schoolId: string | Types.ObjectId, teacherId: string) {
  const classes = await Class.find({
    schoolId,
    $or: [{ formTeacherId: teacherId }, { 'subjects.teacherId': teacherId }],
  });

  const today = toUTCMidnight(new Date());
  const currentTerm = await getCurrentTerm(schoolId);

  const classSummaries = await Promise.all(
    classes.map(async (klass) => {
      const [studentCount, attendanceRows] = await Promise.all([
        Student.countDocuments({ schoolId, classId: klass._id, isActive: true }),
        AttendanceLog.aggregate([
          { $match: { schoolId: new Types.ObjectId(schoolId), classId: klass._id, date: today } },
          { $group: { _id: null, totalMarked: { $sum: 1 }, present: { $sum: { $cond: ['$present', 1, 0] } } } },
        ]),
      ]);
      const row = attendanceRows[0] ?? { totalMarked: 0, present: 0 };
      return {
        classId: klass._id,
        name: klass.name,
        term: currentTerm,
        isFormTeacher: klass.formTeacherId.toString() === teacherId,
        studentCount,
        todaysAttendance: { present: row.present, totalMarked: row.totalMarked },
      };
    })
  );

  return { classes: classSummaries };
}

export async function getParentDashboard(schoolId: string | Types.ObjectId, parentId: string) {
  const [children, scale] = await Promise.all([
    Student.find({ schoolId, guardianUserId: parentId, isActive: true }),
    getGradingScale(schoolId),
  ]);
  const today = toUTCMidnight(new Date());

  const summaries = await Promise.all(
    children.map(async (child) => {
      const [todayLog, allRecentGrades, releases] = await Promise.all([
        AttendanceLog.findOne({ schoolId, studentId: child._id, date: today }),
        Grade.find({ schoolId, studentId: child._id }).sort({ updatedAt: -1 }),
        ResultRelease.find({ schoolId, classId: child.classId }),
      ]);
      // Parents only see grades for a term the school has released for this
      // class, and not while this child's result is withheld.
      const releasedTerms = new Set(
        releases.filter((r) => !r.withheldStudentIds.some((id) => id.equals(child._id))).map((r) => r.term)
      );
      const recentGrades = allRecentGrades.filter((g) => releasedTerms.has(g.term)).slice(0, 5);
      return {
        studentId: child._id,
        name: child.name,
        classId: child.classId,
        presentToday: todayLog ? todayLog.present : null,
        recentGrades: recentGrades.map((g) => ({
          subject: g.subject,
          term: g.term,
          caScore: g.caScore,
          examScore: g.examScore,
          total: g.caScore + g.examScore,
          letterGrade: letterGrade(g.caScore + g.examScore, scale),
        })),
      };
    })
  );

  return { children: summaries };
}
