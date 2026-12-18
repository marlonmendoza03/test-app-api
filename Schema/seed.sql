INSERT INTO "User" ("UserName")
SELECT seed."UserName"
FROM (VALUES
  ('Alice Johnson'),
  ('Brian Chen'),
  ('Casey Morgan')
) AS seed("UserName")
WHERE NOT EXISTS (
  SELECT 1
  FROM "User" AS existing
  WHERE existing."UserName" = seed."UserName"
);

INSERT INTO "Form" ("FormName", "Status")
SELECT seed."FormName", seed."Status"
FROM (VALUES
  ('Contact Form', 'Pending'),
  ('Feedback Form', 'Pending'),
  ('Registration Form', 'Pending'),
  ('Support Request', 'Pending'),
  ('Survey Form', 'Pending')
) AS seed("FormName", "Status")
WHERE NOT EXISTS (
  SELECT 1
  FROM "Form" AS existing
  WHERE existing."FormName" = seed."FormName"
);
