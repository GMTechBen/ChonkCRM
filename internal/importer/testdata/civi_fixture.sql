-- Minimal CiviCRM fixture for testing the importer (the real dump is schema-only).
-- Mirrors the subset of columns the importer reads.

CREATE TABLE IF NOT EXISTS civicrm_contact (
  id INT PRIMARY KEY,
  contact_type VARCHAR(64),
  first_name VARCHAR(64),
  last_name VARCHAR(64),
  organization_name VARCHAR(128),
  household_name VARCHAR(128),
  display_name VARCHAR(128),
  is_deleted TINYINT DEFAULT 0,
  source VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS civicrm_email (
  id INT PRIMARY KEY, contact_id INT, email VARCHAR(255),
  is_primary TINYINT DEFAULT 0, is_bulkmail TINYINT DEFAULT 0, on_hold TINYINT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS civicrm_phone (
  id INT PRIMARY KEY, contact_id INT, phone VARCHAR(64), is_primary TINYINT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS civicrm_address (
  id INT PRIMARY KEY, contact_id INT, street_address VARCHAR(255),
  supplemental_address_1 VARCHAR(255), city VARCHAR(128), postal_code VARCHAR(32),
  is_primary TINYINT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS civicrm_tag (id INT PRIMARY KEY, name VARCHAR(128), description VARCHAR(255));
CREATE TABLE IF NOT EXISTS civicrm_entity_tag (id INT PRIMARY KEY, entity_id INT, tag_id INT, entity_table VARCHAR(64));

INSERT INTO civicrm_contact VALUES
  (1,'Individual','Terry','Nguyen',NULL,NULL,'Terry Nguyen',0,'civi'),
  (2,'Individual','Morgan','Diaz',NULL,NULL,'Morgan Diaz',0,'civi'),
  (3,'Organization',NULL,NULL,'Cascade Trails Org',NULL,'Cascade Trails Org',0,'civi'),
  (4,'Individual','Ghost','Record',NULL,NULL,'Ghost Record',1,'civi');

INSERT INTO civicrm_email VALUES
  (1,1,'terry@example.org',1,0,0),
  (2,2,'morgan@example.org',1,1,0),
  (3,3,'info@cascadetrails.org',1,0,0);

INSERT INTO civicrm_phone VALUES (1,1,'509-555-1000',1);

INSERT INTO civicrm_address VALUES (1,1,'123 Trail Way',NULL,'Winthrop','98862',1);

INSERT INTO civicrm_tag VALUES (1,'Volunteer','Volunteers'),(2,'Donor','Donors');
INSERT INTO civicrm_entity_tag VALUES
  (1,1,1,'civicrm_contact'),
  (2,2,2,'civicrm_contact');
