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

CREATE TABLE IF NOT EXISTS civicrm_financial_type (
  id INT PRIMARY KEY, name VARCHAR(64), is_deductible TINYINT DEFAULT 1
);
INSERT INTO civicrm_financial_type VALUES (1,'Donation',1),(2,'Event Fee',0);

CREATE TABLE IF NOT EXISTS civicrm_contribution (
  id INT PRIMARY KEY, contact_id INT, financial_type_id INT,
  total_amount DECIMAL(20,2), currency VARCHAR(3), contribution_status_id INT,
  trxn_id VARCHAR(255), source VARCHAR(255), receive_date DATETIME, is_test TINYINT DEFAULT 0
);
INSERT INTO civicrm_contribution VALUES
  (1,1,1,100.00,'USD',1,'ch_1','web','2026-01-15 10:00:00',0),
  (2,2,1,50.00,'USD',1,'ch_2','mail','2026-02-01 09:00:00',0),
  (3,3,1,250.00,'USD',1,'ch_3','event','2026-03-10 12:00:00',0),
  (4,1,1,25.00,'USD',2,'ch_4','web','2026-03-20 08:00:00',0),  -- pending (excluded from money total)
  (5,2,1,999.00,'USD',1,'ch_5','test','2026-03-21 08:00:00',1); -- is_test (excluded)

-- Payment processors: one Stripe, one manual. The importer detects Stripe by
-- class_name/name so recurring plans on it are ADOPTED (subscription preserved).
CREATE TABLE IF NOT EXISTS civicrm_payment_processor (
  id INT PRIMARY KEY, name VARCHAR(255), class_name VARCHAR(255),
  payment_processor_type_id INT, is_test TINYINT DEFAULT 0
);
INSERT INTO civicrm_payment_processor VALUES
  (1,'Stripe','Payment_Stripe',NULL,0),
  (2,'Manual','Payment_Manual',NULL,0);

-- Stripe extension customer map (contact_id -> Stripe customer id).
CREATE TABLE IF NOT EXISTS civicrm_stripe_customers (
  id VARCHAR(255), customer_id VARCHAR(255), contact_id INT
);
INSERT INTO civicrm_stripe_customers (id, customer_id, contact_id) VALUES
  ('cus_Chonk2','cus_Chonk2',2);

CREATE TABLE IF NOT EXISTS civicrm_contribution_recur (
  id INT PRIMARY KEY, contact_id INT, amount DECIMAL(20,2), currency VARCHAR(3),
  frequency_unit VARCHAR(16), frequency_interval INT,
  next_sched_contribution_date DATETIME, installments INT DEFAULT 0,
  payment_processor_id INT, processor_id VARCHAR(255), trxn_id VARCHAR(255),
  contribution_status_id INT
);
-- id 1: no processor -> imported as 'import' (manual review). id 2: on Stripe
-- (pp 1) with a live subscription id -> adopted, subscription + customer preserved.
INSERT INTO civicrm_contribution_recur
  (id, contact_id, amount, currency, frequency_unit, frequency_interval,
   next_sched_contribution_date, installments, payment_processor_id, processor_id,
   trxn_id, contribution_status_id) VALUES
  (1,1,20.00,'USD','month',1,'2026-04-01 00:00:00',0,NULL,NULL,NULL,5),
  (2,2,15.00,'USD','month',1,'2026-04-05 00:00:00',0,1,'sub_Chonk123','sub_Chonk123',5);

-- Attachments: civicrm_file holds file metadata; civicrm_entity_file links a
-- file to an entity. Bytes live on disk (CIVI_FILES_DIR); the importer streams
-- them to the BlobStore. File migration is optional (only runs when configured).
CREATE TABLE IF NOT EXISTS civicrm_file (
  id INT PRIMARY KEY, uri VARCHAR(255), mime_type VARCHAR(255)
);
INSERT INTO civicrm_file VALUES
  (1,'waiver_signed.txt','text/plain');

CREATE TABLE IF NOT EXISTS civicrm_entity_file (
  id INT PRIMARY KEY, entity_table VARCHAR(64), entity_id INT, file_id INT
);
INSERT INTO civicrm_entity_file VALUES
  (1,'civicrm_contact',1,1);

CREATE TABLE IF NOT EXISTS civicrm_contribution_page (
  id INT PRIMARY KEY, title VARCHAR(255), intro_text TEXT,
  is_active TINYINT DEFAULT 1, financial_type_id INT, campaign_id INT
);
INSERT INTO civicrm_contribution_page VALUES
  (1,'General Donation','Support our trails',1,1,NULL),
  (2,'Spring Appeal 2026','Give this spring',1,1,NULL);

CREATE TABLE IF NOT EXISTS civicrm_pcp (
  id INT PRIMARY KEY, contact_id INT, title VARCHAR(255), goal_amount DECIMAL(20,2)
);
INSERT INTO civicrm_pcp VALUES (1,1,'Terry Rides for Trails',1000.00);

CREATE TABLE IF NOT EXISTS civicrm_membership_type (
  id INT PRIMARY KEY, name VARCHAR(128), minimum_fee DECIMAL(20,2),
  duration_unit VARCHAR(16), duration_interval INT, financial_type_id INT
);
INSERT INTO civicrm_membership_type VALUES
  (1,'Basic',48.67,'year',1,1),
  (2,'Builder',80.73,'year',1,1);

CREATE TABLE IF NOT EXISTS civicrm_membership (
  id INT PRIMARY KEY, contact_id INT, membership_type_id INT,
  join_date DATE, start_date DATE, end_date DATE, owner_membership_id INT
);
INSERT INTO civicrm_membership VALUES
  (1,1,1,'2025-01-01','2025-01-01','2026-12-31',NULL),
  (2,2,2,'2024-06-01','2024-06-01','2026-05-31',NULL),
  (3,3,1,'2025-01-01','2025-01-01','2026-12-31',1);  -- household member of #1

CREATE TABLE IF NOT EXISTS civicrm_event (
  id INT PRIMARY KEY, title VARCHAR(255), is_public TINYINT DEFAULT 1,
  max_participants INT, start_date DATETIME, end_date DATETIME, is_active TINYINT DEFAULT 1
);
INSERT INTO civicrm_event VALUES
  (1,'Trail Work Day',1,20,'2026-05-01 09:00:00','2026-05-01 15:00:00',1),
  (2,'Youth MTB Camp',1,10,'2026-07-01 09:00:00','2026-07-05 15:00:00',1);

CREATE TABLE IF NOT EXISTS civicrm_participant (
  id INT PRIMARY KEY, contact_id INT, event_id INT, status_id INT, fee_amount DECIMAL(20,2)
);
INSERT INTO civicrm_participant VALUES
  (1,1,1,1,0),      -- registered
  (2,2,1,2,0),      -- attended
  (3,3,2,1,50.00);  -- registered, paid

CREATE TABLE IF NOT EXISTS cividiscount_item (
  id INT PRIMARY KEY, code VARCHAR(64), amount DECIMAL(20,2), amount_type VARCHAR(32), count_max INT
);
INSERT INTO cividiscount_item VALUES
  (1,'EARLYBIRD',15,'percentage',100),
  (2,'FIVEOFF',5.00,'fixed',50);

CREATE TABLE IF NOT EXISTS civicrm_product (
  id INT PRIMARY KEY, name VARCHAR(255), description TEXT, sku VARCHAR(64),
  price DECIMAL(20,2), is_active TINYINT DEFAULT 1
);
INSERT INTO civicrm_product VALUES
  (1,'Sticker Pack','Vinyl trail stickers','STK',5.00,1),
  (2,'Trail Cap','Embroidered cap','CAP',20.00,1);

CREATE TABLE IF NOT EXISTS civicrm_volunteer_project (
  id INT PRIMARY KEY, title VARCHAR(255), is_active TINYINT DEFAULT 1
);
INSERT INTO civicrm_volunteer_project VALUES
  (1,'Trail Stewardship Program',1),
  (2,'Youth Camp Volunteers',1);
