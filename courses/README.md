# Courses

Courses made of lessons, as pages of the site (ADR 0089 step 6).

1. Install it in Extensions → From the list of extensions (or its signed file,
   from this repository's releases). Visitor accounts must be on (People → Visitors): a
   learner's lessons and progress are kept by their account.
2. Turn it on and name its two types ("Courses" and "Lessons" are proposed).
3. Write the lessons, then a course, and pick its lessons in order under
   Course in its settings. A lesson is for those enrolled in its course.
4. Place **Mark as done** on the lessons' page (Design → Templates → Lessons,
   Add a block → Learning), and **Start this course** on the courses' page.

A free course enrols a visitor signed in when they open one of its lessons.
A course marked "Only for those who bought it" is sold by the shop (the type
also sells): its buyer is enrolled when the order is paid.

What it keeps is not content: who enrolled in which course, and the lessons
each learner marked as done. Courses and lessons are entries of the site, and
stay when the extension is turned off or removed.
