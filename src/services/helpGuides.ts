import { UserRole } from '../models/User';

// What each screen is for and how it works, per role. The help assistant
// answers from this text, so keep it in step with the screens.

export const HELP_PAGES = [
  'dashboard',
  'students',
  'admissions',
  'classes',
  'subjects',
  'results',
  'finance',
  'announcements',
  'users',
  'settings',
  'attendance',
  'grades',
] as const;
export type HelpPage = (typeof HELP_PAGES)[number];

const APP_OVERVIEW = `SMIS is a school management system used by Nigerian nursery, primary and secondary schools.
Roles: the school admin sets up and runs the school; teachers mark attendance and enter grades for their classes; parents see their own children's attendance, results and school announcements.

Admin menu: Dashboard, Students, Admissions, Classes, Subjects, Results, Finance, Announcements, Users, Settings.
Teacher menu: Dashboard (My Classes), Attendance, Grades.
Parent menu: My Children.

Setting up a new school, in order (admin):
1. Settings: add the school's terms (e.g. "2025/2026 First Term") and choose the current term. Check the grading scale.
2. Subjects: add every subject the school teaches.
3. Users: create teacher and parent accounts (name, email, temporary password).
4. Classes: create each class with its form teacher, then "Manage subjects" to tick the subjects the class takes and pick a subject teacher for any subject the form teacher doesn't teach.
5. Students: add students to classes and link each one to a parent account.

How results work:
- Each subject's score = CA (continuous assessment: tests, assignments, classwork) out of 40 + Exam out of 60 = total out of 100.
- The total is turned into a grade with the school's grading scale (default: A 70-100 Excellent, B 60-69 Very Good, C 50-59 Good, D 45-49 Fair, E 40-44 Pass, F 0-39 Fail). The admin can change the scale in Settings.
- The form teacher also gives each student a conduct rating and comment per term; the admin can add a remark.
- Parents cannot see grades until the admin releases that class's results for that term on the Results page. Attendance is always visible to parents.

Who can do what:
- A class has one form teacher and can have subject teachers. The form teacher marks the daily attendance, can grade every subject on the class, and sets conduct and comments.
- A subject teacher can only grade the subject they are assigned to on that class, and cannot mark attendance.
- Only the admin can create classes, subjects, terms, accounts and students, change who teaches what, and release results.`;

const GUIDES: Record<HelpPage, Partial<Record<UserRole, string>>> = {
  dashboard: {
    admin: `Admin Dashboard: an overview of the school — student numbers, applicants at each admission stage, students per class, and fees collected against expenses. It is read-only; use the menu to act on anything.`,
    teacher: `My Classes: one card per class the teacher is attached to, showing whether they are the form teacher or a subject teacher, the current term, how many students, and today's attendance. Links go to Attendance and Grades. A class appears here only after the admin assigns the teacher to it on the Classes page.`,
    parent: `My Children: one card per child linked to this parent account. It shows whether the child was marked present today and their recent released grades. "View full result card" shows the whole term's result: each subject's CA, exam, total and grade, the teacher's conduct rating and comment, the admin's remark, and attendance. Pick the term from the dropdown. Results only appear after the school releases them; if the card says results are not released yet, the school is still preparing them. If a child is missing, the school admin needs to link the child to this account.`,
  },
  students: {
    admin: `Students: add a student with full name, date of birth and class ("Add student"). "Link guardian" connects the student to a parent account so the parent can see them — the parent account must be created on the Users page first. "Remove" takes a student off the list but keeps their past records. Moving a student to a different class isn't available on this screen yet. "Result card" opens a student's full result for a chosen term, where the admin can also write the admin remark (e.g. "Approved for promotion").`,
  },
  admissions: {
    admin: `Admissions: tracks applicants from application to enrolment. Add an applicant with "New applicant", or copy the school's public application link ("Copy application link") and share it so parents can apply themselves.
Stages: Applied -> Reviewed -> Interview -> Approved -> Registered -> Active. An applicant can also be Rejected (after review), Not Admitted (after interview) or Withdrawn (any time before Active). Each applicant can only move to the next allowed stage.
Before moving an applicant from Approved to Registered, the registration form must be completed (child's details, parents' details, passport photo and birth certificate). Moving to Active enrols them as a student in the chosen class, and an optional fee can be assigned at the same time.`,
  },
  classes: {
    admin: `Classes: create a class with a name (e.g. "JSS1 Gold" or "Nursery Two") and its form teacher. The form teacher can be changed from the dropdown in the table (a teacher who is form teacher of a class must be replaced here before their account can be removed).
"Manage subjects" sets which subjects the class takes: tick each subject, and under "Taught by" leave "Form teacher" or choose a subject teacher. A class with no subjects shows a red warning — teachers cannot enter any grades for it until subjects are added. Subjects must first exist on the Subjects page.`,
  },
  subjects: {
    admin: `Subjects: the school's master list of subjects. Type a name (and an optional code like MTH) and click "Add subject", or click a quick-add button for a common subject. A name can only exist once. "Rename" changes the name everywhere, including results already entered. "Deactivate" removes the subject from every class and stops it being graded, but keeps grades already entered; "Reactivate" brings it back (it then needs adding to classes again). The Classes column shows how many classes take each subject. After adding subjects, go to Classes -> Manage subjects to give them to classes.`,
  },
  results: {
    admin: `Results Release: parents cannot see grades, conduct or comments until results are released. Each row is a class: choose the term and click "Release" — every parent in that class is notified that results are available. "Unrelease" hides them again (for example to fix a mistake). "Currently released" lists everything parents can see now. Release only after teachers have finished entering grades for that class and term.`,
  },
  finance: {
    admin: `Finance: under Student fees, pick the term, choose a student and assign a fee amount in Naira, then use "Record payment" as the parent pays; each fee shows as paid, partial or unpaid. The top shows fees collected for the term. Under Expenses, record school spending with a category, description and amount.`,
  },
  announcements: {
    admin: `Announcements: post a title and message to every parent — it appears on their dashboard and in their notifications (the bell). Use it for term dates, holidays or schedule changes. Posted announcements are listed below.`,
  },
  users: {
    admin: `Users: create teacher and parent accounts with full name, email, a temporary password and the role, then give the person their email and password to log in. Remove deactivates an account immediately. A teacher who is a form teacher must first be replaced on the Classes page; removing a subject teacher hands their subjects back to the class's form teacher. Removing a parent unlinks them from their children.`,
  },
  settings: {
    admin: `Settings has two parts.
Terms: add each term the school runs (e.g. "2025/2026 First Term") and click "Make current" on the term the school is in now. Every screen opens on the current term, and grades, conduct and result releases can only be saved for a term on this list — so a typo can't create a separate term. Removing a term only hides it from menus; results saved under it are kept.
Grading scale: each band says the lowest total score that gets that grade, plus a remark. One band must start at 0. "Reset to standard Nigerian scale" restores A 70, B 60, C 50, D 45, E 40, F 0. Click "Save grading scale" to apply it; it changes the grade shown on every result, including ones already entered.`,
  },
  attendance: {
    admin: `Mark Attendance: choose the class and date. Every student starts ticked as present; untick anyone absent and type a reason (e.g. "Sick with flu"), then save. The whole class is saved in one go, and saving the same day again updates it. Parents of absent students are notified. The bottom shows each student's attendance rate.`,
    teacher: `Mark Attendance: only the class's form teacher can mark attendance; subject teachers can't. Choose the class and date. Every student starts ticked as present; untick anyone absent and type a reason (e.g. "Sick with flu"), then save. The whole class is saved in one go, and saving the same day again updates it. Parents of absent students are notified. The bottom shows each student's attendance rate. If the class shows no students, either the admin hasn't added students to it or this teacher isn't its form teacher.`,
  },
  grades: {
    admin: `Grades: pick the class and term at the top. To enter a score, choose the student and subject, type the CA score (0-40: tests, assignments, classwork) and the Exam score (0-60), then click "Save grade". The total (out of 100) and the grade are calculated automatically. If that student already has a score in that subject, it is loaded and the button says "Update grade". The table lists every score entered for the class and term.
Conduct & comment (bottom): choose a student, a conduct rating (Excellent, Good, Fair, Needs Improvement) and a short comment, then Save — this appears on the parent's result card.
The subject list comes from the class's subjects; if the class has none, add them on Classes -> Manage subjects. Parents only see grades after the class's results are released on the Results page.`,
    teacher: `Grades: pick the class and term at the top. To enter a score, choose the student and subject, type the CA score (0-40: the student's tests, assignments and classwork for the term) and the Exam score (0-60), then click "Save grade". The total (out of 100) and the grade (A-F) are calculated automatically. If that student already has a score in that subject, it is loaded and the button says "Update grade"; saving replaces it. The table lists every score entered for the class and term.
The subject list shows the subjects this teacher may grade: a form teacher sees every subject on the class; a subject teacher sees only their own subject. If the class has no subjects, or the teacher has none to grade, only the school admin can fix that (Classes -> Manage subjects).
Conduct & comment (bottom, form teacher only): choose a student, a conduct rating and a short comment, then Save — it appears on the parent's result card.
Parents don't see any of this until the school admin releases the class's results for the term.`,
  },
};

export function buildHelpSystemPrompt(page: HelpPage, role: UserRole, facts: string[]): string {
  const guide = GUIDES[page][role] ?? 'This page is not available to this user’s role. Explain which menu items they do have.';
  return `You are the built-in help assistant inside SMIS. You help a ${role} who is on the "${page}" screen understand what the screen is for and what to do next.

How to answer:
- Use plain, simple English for a busy teacher, school admin or parent in Nigeria. Short sentences. No technical words (no "API", "database", "backend").
- Keep answers short: a few sentences, or numbered steps when explaining how to do something.
- Only describe features listed below. If something isn't covered, say SMIS doesn't do that yet or that they should ask the school admin. Never invent buttons, pages or rules.
- If they need something only the school admin can do, say so clearly (unless they are the admin).
- You can only explain — you cannot change anything in SMIS yourself.
- Only answer questions about using SMIS and the school work it supports (e.g. what CA means, how grades are calculated). Politely decline anything unrelated.

About SMIS:
${APP_OVERVIEW}

The "${page}" screen, as seen by a ${role}:
${guide}
${facts.length > 0 ? `\nWhat this user's screen shows right now:\n${facts.map((f) => `- ${f}`).join('\n')}` : ''}`;
}
