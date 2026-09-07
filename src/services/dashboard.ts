import { Types } from 'mongoose';
import { Admission } from '../models/Admission';
import { Student } from '../models/Student';
import { Class } from '../models/Class';
import { AttendanceLog } from '../models/AttendanceLog';
import { Grade } from '../models/Grade';
import { toUTCMidnight } from '../utils/date';
import { letterGrade } from './grading';

export async function getDashboardSummary(schoolId: string | Types.ObjectId) {
  const [admissionsByStage, totalActiveStudents, todaysAttendance] = await Promise.all([
    Admission.aggregate([
      { $match: { schoolId: new Types.ObjectId(schoolId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Student.countDocuments({ schoolId, isActive: true }),
    AttendanceLog.aggregate([
      { $match: { schoolId: new Types.ObjectId(schoolId), date: toUTCMidnight(new Date()) } },
      {
        $group: {
          _id: null,
          totalMarked: { $sum: 1 },
          present: { $sum: { $cond: ['$present', 1, 0] } },
        },
      },
    ]),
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
  };
}

export async function getTeacherDashboard(schoolId: string | Types.ObjectId, teacherId: string) {
  const classes = await Class.find({
    schoolId,
    $or: [{ formTeacherId: teacherId }, { 'subjectTeachers.teacherId': teacherId }],
  });

  const today = toUTCMidnight(new Date());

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
        term: klass.term,
        isFormTeacher: klass.formTeacherId.toString() === teacherId,
        studentCount,
        todaysAttendance: { present: row.present, totalMarked: row.totalMarked },
      };
    })
  );

  return { classes: classSummaries };
}

export async function getParentDashboard(schoolId: string | Types.ObjectId, parentId: string) {
  const children = await Student.find({ schoolId, guardianUserId: parentId, isActive: true });
  const today = toUTCMidnight(new Date());

  const summaries = await Promise.all(
    children.map(async (child) => {
      const [todayLog, recentGrades] = await Promise.all([
        AttendanceLog.findOne({ schoolId, studentId: child._id, date: today }),
        Grade.find({ schoolId, studentId: child._id }).sort({ updatedAt: -1 }).limit(5),
      ]);
      return {
        studentId: child._id,
        name: child.name,
        classId: child.classId,
        presentToday: todayLog ? todayLog.present : null,
        recentGrades: recentGrades.map((g) => ({
          subject: g.subject,
          term: g.term,
          score: g.score,
          letterGrade: letterGrade(g.score),
        })),
      };
    })
  );

  return { children: summaries };
}
