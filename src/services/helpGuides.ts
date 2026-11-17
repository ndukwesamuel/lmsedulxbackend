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
- The form teacher also gives each student a conduct rating and comment per term; the admin can add a remark (Results -> Admin remarks, or a student's result card).
- Parents cannot see grades until the admin releases that class's results for that term on the Results page. Attendance is always visible to parents.

Who can do what:
- A class has one form teacher and can have subject teachers. The form teacher marks the daily attendance, can grade every subject on the class, and sets conduct and comments.
- A subject teacher can only grade the subject they are assigned to on that class, and cannot mark attendance.
- Only the admin can create classes, subjects, terms, accounts and students, change who teaches what, and release results.`;

const GUIDES: Record<HelpPage, Partial<Record<UserRole, string>>> = {
  dashboard: {
    admin: `Admin Dashboard: an overview of the school — student numbers, applicants at each admission stage, students per class, and fees collected against expenses. It is read-only; use the menu to act on anything.`,
    teacher: `My Classes: one card per class the teacher is attached to, showing whether they are the form teacher or a subject teacher, the current term, how many students, and today's attendance. Links go to Attendance and Grades. A class appears here only after the admin assigns the teacher to it on the Classes page.`,
    parent: `My Children: one card per child linked to this parent account. It shows whether the child was marked present today and their recent released grades. "View full result card" shows the whole term's result: each subject's CA, exam, total and grade, the teacher's conduct rating and comment, the admin's remark, and attendance. Pick the term from the dropdown. Results only appear after the school releases them; if the card says results are not released yet, the school is still preparing them. If it says "Result withheld", the school has held back this child's result — the parent should contact the school (often about outstanding fees). When a result is available, "Print / Download result sheet" opens a printable result sheet; click "Print / Save as PDF" and choose a printer, or "Save as PDF" to download it. If a child is missing, the school admin needs to link the child to this account.`,
  },
  students: {
    admin: `Students: the list of all students. Filter by class or search by name at the top. "+ Add student" opens a form: full name, date of birth, class and (optionally) the parent account — the class stays picked so the next child is quick to add. In the list, change a student's class or parent straight from the dropdowns in their row (moving class asks to confirm; "— Not linked —" unlinks the parent). "Edit" fixes the name or date of birth, then Save. "Result card" opens the student's full result for a term at the top of the page, where the admin can also save an admin remark and "Print result sheet". "Remove" takes a student off the list but keeps their past records. Parent accounts must first be created on the Users page.`,
  },
  admissions: {
    admin: `Admissions: tracks applicants from application to enrolment. Add an applicant with "New applicant", or copy the school's public application link ("Copy application link") and share it so parents can apply themselves.
Stages: Applied -> Reviewed -> Interview -> Approved -> Registered -> Active. An applicant can also be Rejected (after review), Not Admitted (after interview) or Withdrawn (any time before Active). Each applicant can only move to the next allowed stage.
Before moving an applicant from Approved to Registered, the registration form must be completed (child's details, parents' details, passport photo and birth certificate). For the passport photo and birth certificate, "Take photo" uses the phone or computer camera (allow camera access when asked; "Switch camera" changes between front and back; "Retake" if it's blurred), or "Upload file" picks an existing picture (the birth certificate can also be a PDF). Large photos are shrunk automatically. Moving to Active enrols them as a student in the chosen class, and an optional fee can be assigned at the same time.`,
  },
  classes: {
    admin: `Classes: create a class with a name (e.g. "JSS1 Gold" or "Nursery Two") and its form teacher. The form teacher can be changed from the dropdown in the table (a teacher who is form teacher of a class must be replaced here before their account can be removed).
"Manage subjects" sets which subjects the class takes: tick each subject, and under "Taught by" leave "Form teacher" or choose a subject teacher. A class with no subjects shows a red warning — teachers cannot enter any grades for it until subjects are added. Subjects must first exist on the Subjects page.`,
  },
  subjects: {
    admin: `Subjects: the school's master list of subjects. Type a name (and an optional code like MTH) and click "Add subject", or click a quick-add button for a common subject. A name can only exist once. "Rename" changes the name everywhere, including results already entered. "Deactivate" removes the subject from every class and stops it being graded, but keeps grades already entered; "Reactivate" brings it back (it then needs adding to classes again). The Classes column shows how many classes take each subject. After adding subjects, go to Classes -> Manage subjects to give them to classes.`,
  },
  results: {
    admin: `Results has two tabs.
Release results: parents cannot see grades, conduct or comments until results are released. Pick the term at the top; each row is a class showing whether it is released and how many pupils are held back. "Choose pupils & release" lists every pupil with a tick box and their fee status for the term: ticked pupils' parents will see the result, unticked pupils are held back (their parent sees "Result withheld, please contact the school"). "Hold back everyone who owes fees" unticks every pupil whose fee for the term isn't fully paid; "Tick everyone" ticks them all. Click "Release to N pupils" — those parents are notified. Later, "Change pupils" lets you tick a held-back pupil once they pay; click "Save changes" and their parent is notified then. "Unrelease" hides the class's results from all parents again (for example to fix a mistake). Release only after teachers have finished entering scores.
Admin remarks: choose a class and term; every student is listed with the teacher's conduct and comment beside a box for the admin's remark (e.g. "Promoted to the next class"). Type the remarks, then click "Save all" at the bottom. Rows with unsaved changes are highlighted yellow; "Undo changes" puts them back.`,
  },
  finance: {
    admin: `Finance has two tabs; the top shows fees collected and still owed for the term, and total expenses.
School fees: choose the class and term. Every student in the class is listed with a "Fee" box and a "Paid so far" box (the total the parent has paid this term, not just the latest payment); balance and status (paid / partial / unpaid / overpaid) are worked out automatically. To give the whole class the same fee, type it in "Same fee for the whole class" and click "Fill every row". When a parent pays more, increase their "Paid so far". Then click "Save all" at the bottom. Yellow rows are not saved yet; red rows have a problem to fix. "Remove" deletes a student's fee for that term (it asks to confirm). The bottom row shows the class total, collected and owed.
Expenses: record school spending with a category, description and amount ("Add expense"); they're listed below.`,
  },
  announcements: {
    admin: `Announcements: post a title and message to every parent — it appears on their dashboard and in their notifications (the bell). Use it for term dates, holidays or schedule changes. Posted announcements are listed below.`,
  },
  users: {
    admin: `Users: create teacher and parent accounts with full name, email, a temporary password and the role, then give the person their email and password to log in. Remove deactivates an account immediately. A teacher who is a form teacher must first be replaced on the Classes page; removing a subject teacher hands their subjects back to the class's form teacher. Removing a parent unlinks them from their children.`,
  },
  settings: {
    admin: `Settings has three parts.
School profile: the school's name, motto, address, phone, the head of school's name, the school logo, the head's signature and the school stamp (each by "Take photo" or "Upload file"; "Remove" clears it — for the signature and stamp, sign or stamp a clean white sheet and photograph it close up), the school colour (pick a swatch or any colour; it previews immediately and very light colours are darkened so text stays readable), and the school's wording: whether children are called Students or Pupils, whether the head is the Head Teacher, Principal, Proprietor or Proprietress, and whether a class's own teacher is the Form Teacher or Class Teacher. Click "Save school profile". The logo and name replace "SMIS" in the menu, and the logo, colour, motto, wording, signature and stamp appear on the parents' application page and on printed result sheets.
Terms: add each term the school runs (e.g. "2025/2026 First Term") and click "Make current" on the term the school is in now. Every screen opens on the current term, and grades, conduct and result releases can only be saved for a term on this list — so a typo can't create a separate term. Removing a term only hides it from menus; results saved under it are kept.
Grading scale: each band says the lowest total score that gets that grade, plus a remark. One band must start at 0. "Reset to standard Nigerian scale" restores A 70, B 60, C 50, D 45, E 40, F 0. Click "Save grading scale" to apply it; it changes the grade shown on every result, including ones already entered.`,
  },
  attendance: {
    admin: `Mark Attendance: choose the class and date. Every student starts ticked as present; untick anyone absent and type a reason (e.g. "Sick with flu"), then save. The whole class is saved in one go, and saving the same day again updates it. Parents of absent students are notified. The bottom shows each student's attendance rate.`,
    teacher: `Mark Attendance: only the class's form teacher can mark attendance; subject teachers can't. Choose the class and date. Every student starts ticked as present; untick anyone absent and type a reason (e.g. "Sick with flu"), then save. The whole class is saved in one go, and saving the same day again updates it. Parents of absent students are notified. The bottom shows each student's attendance rate. If the class shows no students, either the admin hasn't added students to it or this teacher isn't its form teacher.`,
  },
  grades: {
    admin: `Grades: pick the class, term and subject at the top. Every student in the class is listed with a CA box (0-40: tests, assignments and classwork for the term) and an Exam box (0-60). The total (out of 100) and grade appear as you type. Type scores for as many students as you like, then click "Save all" at the bottom — it saves everything for that subject at once. Yellow rows are typed but not saved yet; red rows have a problem (e.g. CA above 40, or only one of the two boxes filled) and must be fixed before saving. "Undo changes" puts back the last saved scores. "Delete" on a row removes that student's saved score for the subject (it asks to confirm); "Clear" empties a row that was not saved yet. If you switch class, term or subject with unsaved scores, it asks first.
Conduct & comments tab: every student is listed with a conduct rating (Excellent, Good, Fair, Needs Improvement, or Not set) and a comment box; fill them in and click "Save all". These appear on the parent's result card.
The subject list comes from the class's subjects; if the class has none, add them on Classes -> Manage subjects. Parents only see scores after the class's results are released on the Results page.`,
    teacher: `Grades: pick the class, term and subject at the top. Every student in the class is listed with a CA box (0-40: tests, assignments and classwork for the term) and an Exam box (0-60). The total (out of 100) and grade appear as you type. Type scores for as many students as you like, then click "Save all" at the bottom — it saves everything for that subject at once. Yellow rows are typed but not saved yet; red rows have a problem (e.g. CA above 40, or only one of the two boxes filled) and must be fixed before saving. "Undo changes" puts back the last saved scores. "Delete" on a row removes that student's saved score for the subject (it asks to confirm); "Clear" empties a row that was not saved yet. If you switch class, term or subject with unsaved scores, it asks first.
A form teacher sees every subject on the class; a subject teacher sees only their own subject. If the class has no subjects, or the teacher has none to grade, only the school admin can fix that (Classes -> Manage subjects).
Conduct & comments tab (form teacher only): every student is listed with a conduct rating and a comment box; fill them in and click "Save all". They appear on the parent's result card.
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
