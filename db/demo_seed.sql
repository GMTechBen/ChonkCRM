-- Demo data for clicking around the OpenCRM UI. Idempotent: re-running wipes the
-- previous demo set (everything tagged source/legacy_table='demo') and rebuilds.
-- Themed for Chonk Cat Collective. NOT for production.

DO $$
DECLARE
  chap uuid[];
  fund_trails uuid; fund_camp uuid; fund_edu uuid; fund_gen uuid;
  mt_basic uuid; mt_builder uuid; mt_epic uuid;
  sk_saw uuid; sk_lead uuid; sk_counsel uuid; sk_aid uuid; sk_design uuid;
  cert_saw uuid; cert_wfa uuid;
  ev_trail uuid; ev_camp uuid; ev_lesson uuid; ev_gala uuid;
  camp1 uuid; camp2 uuid;
  firsts text[] := array['Dana','Marcus','Priya','Terry','Sofia','Liam','Nadia','Owen','Maya','Ethan',
                         'Chloe','Diego','Aisha','Noah','Kira','Jonas','Lena','Sam','Ravi','Tess',
                         'Bruno','Ingrid','Cole','Amara','Felix','Wren','Hugo','Zoe','Theo','Mira',
                         'Dario','Elsa','Kai','Nora','Gus','Ivy','Rex','Luna','Otto','Bea'];
  lasts text[]  := array['Rider','Okafor','Nguyen','Alvarez','Bergstrom','Cho','Delgado','Ellis','Frost','Gupta',
                         'Haas','Ibarra','Jensen','Kwon','Lund','Moreno','Novak','Ortega','Park','Quinn'];
  lifecycles text[] := array['donor','member','volunteer','prospect','lapsed'];
  tag_vol uuid; tag_major uuid; tag_monthly uuid; admin_uid uuid; seg_major uuid; ladder_donor uuid;
  cid uuid; oid uuid; i int; j int; k int; ndon int; amt int; created timestamptz; mjoin date; nm text;
BEGIN
  SELECT id INTO admin_uid FROM users WHERE email='admin@opencrm.local' LIMIT 1;
  -- ---- clean prior demo data ----
  DELETE FROM email_sends WHERE to_email LIKE '%@example.org';  -- cascades email_events
  DELETE FROM contacts WHERE source='demo';                 -- cascades orders/payments/memberships/opportunities/etc.
  DELETE FROM funds WHERE legacy_table='demo';
  DELETE FROM campaigns WHERE legacy_table='demo';
  -- Clear any memberships pointing at demo types (incl. automation/tier-created ones
  -- on non-demo contacts) so the type rows can be removed.
  DELETE FROM memberships WHERE type_id IN (SELECT id FROM membership_types WHERE legacy_table='demo');
  DELETE FROM membership_types WHERE legacy_table='demo';
  DELETE FROM events WHERE legacy_table='demo';
  DELETE FROM message_templates WHERE name LIKE 'Demo:%';
  DELETE FROM grants WHERE legacy_table='demo';
  DELETE FROM tasks WHERE notes='demo';
  DELETE FROM pledges WHERE legacy_table='demo';
  DELETE FROM cases WHERE legacy_table='demo';
  DELETE FROM surveys WHERE slug LIKE 'demo-%';         -- cascades survey_responses
  DELETE FROM automation_rules WHERE name LIKE 'Demo:%'; -- cascades rule_runs + segment_state
  DELETE FROM lists WHERE name LIKE 'Demo:%';
  DELETE FROM tier_ladders WHERE name LIKE 'Demo:%';    -- cascades tier_levels
  DELETE FROM skills WHERE name = ANY(array['Sawyer','Ride Leader','Camp Counselor','First Aid','Trail Design']);
  DELETE FROM certifications WHERE name = ANY(array['Certified Sawyer','Wilderness First Aid']);
  DELETE FROM tags WHERE name = ANY(array['demo_volunteer','demo_major_donor','demo_monthly']);

  SELECT array_agg(id) INTO chap FROM chapters;

  -- ---- catalog: funds ----
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Trail Maintenance','TRAIL',true,'demo') RETURNING id INTO fund_trails;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Youth Camps','CAMP',true,'demo') RETURNING id INTO fund_camp;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Education Programs','EDU',true,'demo') RETURNING id INTO fund_edu;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('General Fund','GEN',true,'demo') RETURNING id INTO fund_gen;

  -- ---- catalog: campaigns ----
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('2026 Trail Fund Drive',5000000,'active','demo') RETURNING id INTO camp1;
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Youth Camp Scholarships',2000000,'active','demo') RETURNING id INTO camp2;

  -- ---- catalog: membership types ----
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Basic','basic',3500,'year',1,'demo') RETURNING id INTO mt_basic;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Trail Builder','builder',7500,'year',1,'demo') RETURNING id INTO mt_builder;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Team Epic','epic',25000,'year',1,'demo') RETURNING id INTO mt_epic;

  -- ---- catalog: skills + certifications ----
  INSERT INTO skills (name) VALUES ('Sawyer') RETURNING id INTO sk_saw;
  INSERT INTO skills (name) VALUES ('Ride Leader') RETURNING id INTO sk_lead;
  INSERT INTO skills (name) VALUES ('Camp Counselor') RETURNING id INTO sk_counsel;
  INSERT INTO skills (name) VALUES ('First Aid') RETURNING id INTO sk_aid;
  INSERT INTO skills (name) VALUES ('Trail Design') RETURNING id INTO sk_design;
  INSERT INTO certifications (name) VALUES ('Certified Sawyer') RETURNING id INTO cert_saw;
  INSERT INTO certifications (name) VALUES ('Wilderness First Aid') RETURNING id INTO cert_wfa;

  -- ---- catalog: events ----
  INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
    VALUES ('demo-methow-trail-day','Methow Trail Work Day','trail_day','active',true,40, now()+interval '14 days','Methow Valley', chap[1],'demo') RETURNING id INTO ev_trail;
  INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
    VALUES ('demo-youth-camp','Summer Youth MTB Camp','camp','active',true,24, now()+interval '45 days','Leavenworth', chap[2],'demo') RETURNING id INTO ev_camp;
  INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
    VALUES ('demo-mtb-lesson','Intro to MTB Lesson','class','active',true,12, now()+interval '7 days','Bellingham', chap[3],'demo') RETURNING id INTO ev_lesson;
  INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
    VALUES ('demo-fall-gala','Fall Fundraiser Gala','fundraiser','active',true,150, now()+interval '60 days','Seattle', chap[4],'demo') RETURNING id INTO ev_gala;

  -- ---- catalog: comms templates ----
  INSERT INTO message_templates (name, channel, subject, body) VALUES
    ('Demo: Welcome','email','Welcome to Chonk, {{first_name}}!','Hi {{first_name}},'||chr(10)||'Thanks for joining Chonk Cat Collective. See you on the trails!'),
    ('Demo: Thank You','email','Thank you for your gift, {{first_name}}','Hi {{first_name}},'||chr(10)||'Your support keeps our trails rolling. Thank you!');

  -- ---- tags ----
  INSERT INTO tags (name, label) VALUES ('demo_volunteer','Volunteer') RETURNING id INTO tag_vol;
  INSERT INTO tags (name, label) VALUES ('demo_major_donor','Major Donor') RETURNING id INTO tag_major;
  INSERT INTO tags (name, label) VALUES ('demo_monthly','Monthly Donor') RETURNING id INTO tag_monthly;

  -- ---- contacts + related ----
  FOR i IN 1..40 LOOP
    nm := firsts[i] || ' ' || lasts[1+(i%20)];
    INSERT INTO contacts (kind, first_name, last_name, display_name, lifecycle_stage, source, primary_chapter_id)
      VALUES ('person', firsts[i], lasts[1+(i%20)], nm, lifecycles[1+(i%5)], 'demo', chap[1+(i%11)])
      RETURNING id INTO cid;
    INSERT INTO emails (contact_id, address, is_primary)
      VALUES (cid, lower(firsts[i]||'.'||lasts[1+(i%20)]||i||'@example.org'), true);
    INSERT INTO phones (contact_id, number_e164, is_primary)
      VALUES (cid, '+120655501'||lpad(i::text,2,'0'), true);

    -- donations for ~2/3 of contacts, 2-5 gifts each spread across ~2 years
    IF i % 3 <> 0 THEN
      ndon := 2 + (i % 4);
      FOR j IN 1..ndon LOOP
        amt := (array[2500,5000,10000,2000,25000,7500,50000,15000])[1+((i*3+j)%8)];
        created := now() - ((((i*37 + j*97 + i*j*5) % 700) + 6) || ' days')::interval;
        INSERT INTO orders (contact_id, status, currency, total_cents, source, campaign_id, created_at)
          VALUES (cid,'completed','USD',amt,'demo',(array[camp1,camp2])[1+(j%2)],created) RETURNING id INTO oid;
        INSERT INTO order_items (order_id, kind, amount_cents, fund_id, label)
          VALUES (oid,'donation',amt,(array[fund_trails,fund_camp,fund_edu,fund_gen])[1+((i+j)%4)],'Donation');
        INSERT INTO payments (order_id, contact_id, amount_cents, currency, method, processor, status, net_cents, received_at)
          VALUES (oid,cid,amt,'USD','card','mock','completed',amt,created);
        INSERT INTO activities (contact_id, type, subject, occurred_at)
          VALUES (cid,'donation','Donation of $'||(amt/100)::text,created);
      END LOOP;
      IF amt >= 25000 THEN
        INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_major,'contact',cid) ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    -- memberships for ~half; join dates spread over 2 years so some have lapsed
    IF i % 2 = 0 THEN
      mjoin := current_date - ((i*40) % 760);
      INSERT INTO memberships (contact_id, type_id, join_date, start_date, end_date, auto_renew, source)
        VALUES (cid,(array[mt_basic,mt_builder,mt_epic])[1+(i%3)], mjoin, mjoin, mjoin + interval '1 year', (i%4=0),'demo');
    END IF;

    -- event registrations for ~3/4
    IF i % 4 <> 0 THEN
      INSERT INTO registrations (event_id, contact_id, status, role, source)
        VALUES ((array[ev_trail,ev_camp,ev_lesson,ev_gala])[1+(i%4)], cid,
                (array['registered','attended'])[1+(i%2)], (array['participant','volunteer'])[1+(i%2)],'demo');
    END IF;

    -- volunteers (skills + hours + some certs) for ~1/3
    IF i % 3 = 0 THEN
      INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_vol,'contact',cid) ON CONFLICT DO NOTHING;
      INSERT INTO contact_skills (contact_id, skill_id) VALUES (cid,(array[sk_saw,sk_lead,sk_counsel,sk_aid,sk_design])[1+(i%5)]) ON CONFLICT DO NOTHING;
      FOR k IN 0..3 LOOP
        INSERT INTO hours_log (contact_id, hours, source, activity_date, note)
          VALUES (cid, 3+((i+k)%6), 'trail_day', current_date - (k*120 + (i%45)), 'demo: trail work day');
      END LOOP;
      IF i % 6 = 0 THEN
        INSERT INTO contact_certifications (contact_id, certification_id, issued_at, expires_at, source)
          VALUES (cid, cert_saw, current_date-200, current_date+500, 'demo');
      END IF;
    END IF;

    -- tasks assigned to admin, tied to some contacts (varied due dates + priority)
    IF i % 4 = 0 THEN
      INSERT INTO tasks (title, status, priority, due_date, assignee_id, contact_id, created_by, notes) VALUES
        ((array['Call about renewal','Thank-you for recent gift','Invite to trail day','Follow up on pledge','Send year-end statement'])[1+(i%5)],
         'open', (array['low','normal','high'])[1+(i%3)],
         current_date + ((i%7)-3), admin_uid, cid, admin_uid, 'demo');
    END IF;

    -- a monthly recurring plan for a handful of donors (Stripe-style, mock)
    IF i % 7 = 0 THEN
      INSERT INTO recurring_plans (contact_id, amount_cents, currency, frequency, interval_count, processor, status, next_run_at, processor_subscription_id)
        VALUES (cid, 2000, 'USD', 'month', 1, 'mock', 'active', now()+interval '20 days', 'sub_demo_'||i);
      INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_monthly,'contact',cid) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  -- ---- grants pipeline ----
  INSERT INTO grants (name, grantor, program, status, amount_requested_cents, amount_awarded_cents, fund_id, submitted_date, decision_date, report_due_date, legacy_table) VALUES
    ('2026 Trail Stewardship', 'REI Cooperative Action Fund', 'Trail Maintenance', 'awarded', 5000000, 4500000, fund_trails, current_date-120, current_date-60, current_date+90, 'demo'),
    ('Youth MTB Access', 'Washington State Recreation Office', 'Youth Camps', 'reporting', 3000000, 2500000, fund_camp, current_date-200, current_date-150, current_date+20, 'demo'),
    ('Singletrack Expansion', 'Yakima Valley Community Foundation', 'Trail Maintenance', 'applied', 7500000, 0, fund_trails, current_date-25, NULL, NULL, 'demo'),
    ('Adaptive MTB Program', 'Chonk Health Foundation', 'Education Programs', 'prospect', 4000000, 0, fund_edu, NULL, NULL, NULL, 'demo'),
    ('Trail Signage Initiative', 'Local REI Store Grant', 'Trail Maintenance', 'declined', 1500000, 0, fund_trails, current_date-90, current_date-30, NULL, 'demo'),
    ('2025 Camp Scholarships', 'Bezos Family Foundation', 'Youth Camps', 'closed', 2000000, 2000000, fund_camp, current_date-400, current_date-350, current_date-30, 'demo');

  -- ---- pledges (with schedules) ----
  INSERT INTO pledges (contact_id, amount_cents, installments, frequency, start_date, fund_id, notes, status, legacy_table)
  SELECT id, 120000, 12, 'month', current_date - interval '2 months', fund_trails, 'Annual trail pledge', 'active', 'demo'
  FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 3;
  INSERT INTO pledge_installments (pledge_id, seq, due_date, amount_cents, status, paid_date)
  SELECT p.id, gs, (p.start_date + (gs-1) * interval '1 month')::date, p.amount_cents/12,
         CASE WHEN gs<=2 THEN 'paid' ELSE 'pending' END,
         CASE WHEN gs<=2 THEN (p.start_date + (gs-1) * interval '1 month')::date ELSE NULL END
  FROM pledges p CROSS JOIN generate_series(1,12) gs WHERE p.legacy_table='demo';

  -- ---- cases ----
  INSERT INTO cases (contact_id, case_type_id, subject, status, priority, assignee_id, details, legacy_table)
  SELECT c.id, (SELECT id FROM case_types ORDER BY random() LIMIT 1),
    (array['Membership renewal question','Trail access concern','Scholarship application','Volunteer waiver follow-up','Refund request'])[1+(rn::int % 5)],
    (array['open','open','open','resolved','closed'])[1+(rn::int % 5)],
    (array['low','normal','high'])[1+(rn::int % 3)], admin_uid, 'Follow up as needed.', 'demo'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 8) c;

  -- ---- moves-management pipeline (opportunities) ----
  INSERT INTO opportunities (contact_id, owner_id, title, stage, status, amount_cents, probability,
                             expected_close, fund_id, next_action, next_action_date, closed_at, notes)
  SELECT c.id, admin_uid,
    (array['Major gift ask','Capital campaign lead','Planned gift conversation','Board matching gift','Corporate sponsorship'])[1+(rn::int % 5)],
    (array['identification','qualification','cultivation','solicitation','stewardship'])[1+(rn::int % 5)],
    CASE WHEN rn::int % 11 = 0 THEN 'won' ELSE 'open' END,
    (array[500000,1000000,2500000,250000,5000000])[1+(rn::int % 5)],
    (array[10,25,50,75,90])[1+(rn::int % 5)],
    current_date + (rn::int % 90), fund_trails,
    'Schedule follow-up call', current_date + (rn::int % 14),
    CASE WHEN rn::int % 11 = 0 THEN now() - (rn::int % 60 || ' days')::interval END,
    'Cultivating toward a year-end ask.'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 14) c;

  -- ---- demo email campaign sends + open/click events (for comms analytics) ----
  INSERT INTO message_templates (name, channel, subject, body) VALUES
    ('Demo: Spring Newsletter','email','Spring trails are calling 🚵',
     '<html><body><h1>Hi {{first_name}}</h1><p>Big season ahead. <a href="https://chonkcrm.com/events">See upcoming events</a>.</p></body></html>'),
    ('Demo: Year-End Appeal','email','Help us build more trails',
     '<html><body><p>Dear {{first_name}}, please <a href="https://chonkcrm.com/donate">donate today</a> or <a href="https://chonkcrm.com/volunteer">volunteer with us</a>.</p></body></html>');

  INSERT INTO email_sends (contact_id, template_id, to_email, subject, status, opened_at, clicked_at, created_at)
  SELECT c.id, t.id, e.address, t.subject, 'sent',
    CASE WHEN c.rn % 3 <> 0 THEN now() - ((c.rn % 48)::text||' hours')::interval END,
    CASE WHEN c.rn % 4 = 0 THEN now() - ((c.rn % 24)::text||' hours')::interval END,
    now() - ((c.rn % 20)::text||' days')::interval
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo') c
  JOIN LATERAL (SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1) e ON true
  CROSS JOIN (SELECT id, subject FROM message_templates WHERE name LIKE 'Demo:%') t;

  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT id, 'open', NULL, opened_at FROM email_sends WHERE opened_at IS NOT NULL AND to_email LIKE '%@example.org';

  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT es.id, 'click',
    (array['https://chonkcrm.com/events','https://chonkcrm.com/donate','https://chonkcrm.com/volunteer'])[1+((row_number() OVER ())::int % 3)],
    es.clicked_at
  FROM email_sends es WHERE es.clicked_at IS NOT NULL AND es.to_email LIKE '%@example.org';

  -- ---- surveys + petition (web-accessible, feeds responses back to contacts) ----
  INSERT INTO surveys (slug, title, description, kind, status, fields, settings, published_at) VALUES
  ('demo-rider-survey','2026 Rider Experience Survey','Tell us how we can improve your trail experience.','survey','published',
   '[{"id":"q1","type":"radio","props":{"label":"How often do you ride our trails?","options":["Weekly","Monthly","A few times a year","Rarely"]}},
     {"id":"q2","type":"checkbox","props":{"label":"Which programs interest you?","options":["Trail days","Youth camps","Skills clinics","Advocacy"]}},
     {"id":"q3","type":"text","props":{"label":"What trail would you like to see built next?"}}]'::jsonb,
   '{"thank_you":"Thanks for helping us build better trails!"}'::jsonb, now()-interval '10 days'),
  ('demo-protect-trails','Protect Public Trail Access','Sign to tell county leaders that mountain bikers value trail access.','petition','published',
   '[]'::jsonb, '{"goal":500,"thank_you":"Thank you for adding your name!"}'::jsonb, now()-interval '20 days');

  INSERT INTO survey_responses (survey_id, contact_id, display_name, email, answers, comment, submitted_at)
  SELECT sv.id, c.id, c.display_name,
    COALESCE((SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),''),
    jsonb_build_object(
      'q1',(array['Weekly','Monthly','A few times a year','Rarely'])[1+(c.rn::int%4)],
      'q2', to_jsonb(array[(array['Trail days','Youth camps','Skills clinics','Advocacy'])[1+(c.rn::int%4)]]),
      'q3','More flow trails please'),
    '', now()-((c.rn::int%15)::text||' days')::interval
  FROM (SELECT id, display_name, row_number() OVER () rn FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 22) c
  CROSS JOIN (SELECT id FROM surveys WHERE slug='demo-rider-survey') sv;

  INSERT INTO survey_responses (survey_id, contact_id, display_name, email, answers, comment, submitted_at)
  SELECT sv.id, c.id, c.display_name,
    COALESCE((SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),''),
    '{}'::jsonb,
    (array['Trails are vital to our community!','Keep public lands open','Love riding here','']) [1+(c.rn::int%4)],
    now()-((c.rn::int%19)::text||' days')::interval
  FROM (SELECT id, display_name, row_number() OVER () rn FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 30) c
  CROSS JOIN (SELECT id FROM surveys WHERE slug='demo-protect-trails') sv;

  -- ---- fundraising-level segment + Zapier-style automations ----
  INSERT INTO lists (name, description, kind, filter)
    VALUES ('Demo: $1,000+ Donors','Lifetime giving of $1,000 or more','smart','{"giving_total_gte":100000}'::jsonb)
    RETURNING id INTO seg_major;

  -- Event trigger: a $500+ gift tags the donor as a major donor.
  INSERT INTO automation_rules (name, description, trigger, conditions, actions)
    VALUES ('Demo: Large gift → tag major donor','Tag donors who give $500 or more','donation.completed',
      '[{"field":"amount_cents","op":"gte","value":50000}]'::jsonb,
      ('[{"type":"add_tag","tag_id":"'||tag_major||'"}]')::jsonb);

  -- Segment/level trigger: entering the $1,000+ donors segment upgrades the
  -- contact's membership to the top tier and tags them.
  INSERT INTO automation_rules (name, description, trigger, segment_id, conditions, actions, backfill)
    VALUES ('Demo: $1,000+ donors → Major Donor tier','Upgrade lifetime major donors and steward them','segment.entered',
      seg_major, '[]'::jsonb,
      ('[{"type":"change_membership","type_id":"'||mt_epic||'"},{"type":"add_tag","tag_id":"'||tag_major||'"}]')::jsonb,
      false);

  -- ---- donor tier ladder (auto-assign membership tier by this-year giving) ----
  INSERT INTO tier_ladders (name, description)
    VALUES ('Demo: Donor Levels','Assign membership tier by giving this calendar year') RETURNING id INTO ladder_donor;
  INSERT INTO tier_levels (ladder_id, position, name, filter, membership_type_id, is_default) VALUES
    (ladder_donor, 0, 'Gold',   '{"window":"this_year","window_giving_gte":50000}'::jsonb, mt_epic,    false),
    (ladder_donor, 1, 'Silver', '{"window":"this_year","window_giving_gte":10000}'::jsonb, mt_builder, false),
    (ladder_donor, 2, 'Bronze', '{}'::jsonb,                                              mt_basic,   true);

  RAISE NOTICE 'Demo seed complete: 40 contacts + donations, memberships, events, volunteers, comms, grants, pledges, cases, pipeline, email analytics, surveys, automations, tier ladder.';
END $$;
