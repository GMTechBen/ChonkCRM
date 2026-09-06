-- Demo data for Chonk Cat Collective. Idempotent: re-running wipes the
-- previous demo set (everything tagged source/legacy_table='demo') and rebuilds.
-- Themed for Chonk Cat Collective. NOT for production.
--
-- Scale: ~700 people + orgs across the 11 chapters, ~3,000+ gifts over ~2.5 years,
-- memberships across the three tiers (Basic / Builder / Team Epic), recurring
-- sustainers, ~40 events + registrations, volunteers with shifts + logged hours,
-- pledges, grants, cases, a moves-management pipeline, comms analytics, surveys.

DO $$
DECLARE
  -- chapters
  chap_all uuid;
  c_cascades uuid; c_west uuid; c_south uuid; c_central uuid; c_east uuid;
  c_sw uuid; c_methow uuid; c_cowlitz uuid; c_columbia uuid; c_kittitas uuid;
  chap_bag uuid[];
  -- catalog
  fund_annual uuid; fund_trails uuid; fund_youth uuid; fund_advocacy uuid; fund_capital uuid; fund_gen uuid;
  mt_basic uuid; mt_builder uuid; mt_epic uuid; mt_bag uuid[];
  sk_saw uuid; sk_lead uuid; sk_counsel uuid; sk_aid uuid; sk_design uuid; sk_bag uuid[];
  cert_saw uuid; cert_wfa uuid;
  camp_gt uuid; camp_ye uuid; camp_spring uuid; camp_trailathon uuid; camp_capital uuid; camp_bag uuid[];
  evs uuid[]; ev_paid uuid[]; vshifts uuid[];
  tag_vol uuid; tag_major uuid; tag_monthly uuid; tag_board uuid; tag_lapsed uuid;
  admin_uid uuid; seg_major uuid; ladder_donor uuid;
  -- name pools
  firsts text[] := array[
    'Dana','Marcus','Priya','Terry','Sofia','Liam','Nadia','Owen','Maya','Ethan',
    'Chloe','Diego','Aisha','Noah','Kira','Jonas','Lena','Sam','Ravi','Tess',
    'Bruno','Ingrid','Cole','Amara','Felix','Wren','Hugo','Zoe','Theo','Mira',
    'Dario','Elsa','Kai','Nora','Gus','Ivy','Rex','Luna','Otto','Bea',
    'Aaron','Bianca','Caleb','Delia','Emmett','Farah','Gavin','Hana','Isaac','Jada',
    'Kane','Lucia','Micah','Nia','Oscar','Paige','Quincy','Rosa','Silas','Tara',
    'Umar','Vera','Wes','Xena','Yusuf','Zara'];
  lasts text[]  := array[
    'Rider','Okafor','Nguyen','Alvarez','Bergstrom','Cho','Delgado','Ellis','Frost','Gupta',
    'Haas','Ibarra','Jensen','Kwon','Lund','Moreno','Novak','Ortega','Park','Quinn',
    'Ramsey','Sato','Tran','Underwood','Vance','Whitfield','Xiong','Yates','Zimmer','Ashby',
    'Barnes','Castillo','Doyle','Eastman','Flores','Grady','Hartley','Iverson','Jain','Kramer',
    'Larsen','Mercer','Navarro','Odom','Petrov','Reyes','Stein','Vogel'];
  lifecycles text[] := array['donor','member','volunteer','prospect','lapsed'];
  wa_cities text[] := array['Seattle','Bellingham','Tacoma','Wenatchee','Spokane','Vancouver','Winthrop','Yakima','Ellensburg','Bremerton','Olympia','Leavenworth','Twisp','Cle Elum','Chelan'];
  streets text[] := array['Cascade','Alder','Ridge','Summit','Cedar','Meadow','Douglas','Basalt','Larch','Ponderosa','Sitka','Rainier'];
  orgs text[] := array[
    'Cascade Bicycle Shop','Methow Cycle & Sport','Singletrack Sports','REI Co-op','Chonk Health Foundation',
    'Bezos Family Foundation','Yakima Valley Community Foundation','Kona Bicycles','Trek Bicycle Seattle',
    'Chuckanut Brewery','Old Town Bicycle','Recreation Northwest','Washington Trails Assoc.','Bank of the Cascades',
    'Methow Valley Ranger District','Kittitas County Parks','Boeing Employees Fund','Microsoft Giving','Amazon Smile Trust',
    'North Sound Physical Therapy','Sun Country Cycles','Cascadia Law Group','Peak Design Studio','Alpine Threads Co.',
    'Ridgeline Realty'];
  cid uuid; oid uuid; pid uuid; mid uuid; i int; j int; k int; ndon int; amt int;
  created timestamptz; mjoin date; nm text; tierpick int; chpick uuid; primeoff int;
BEGIN
  SELECT id INTO admin_uid FROM users WHERE email='admin@opencrm.local' LIMIT 1;

  -- ---------------------------------------------------------------------------
  -- clean prior demo data + normalize base catalog (tiers, chapter naming)
  -- ---------------------------------------------------------------------------
  DELETE FROM email_sends WHERE to_email LIKE '%@example.org';   -- cascades email_events
  DELETE FROM contacts WHERE source='demo';                      -- cascades orders/payments/memberships/etc.
  DELETE FROM funds WHERE legacy_table='demo';
  DELETE FROM campaigns WHERE legacy_table='demo';
  DELETE FROM tier_ladders;                                      -- cascades tier_levels (FK to membership_types)
  DELETE FROM automation_rules WHERE name LIKE 'Demo:%';
  DELETE FROM memberships;                                       -- reset all memberships
  DELETE FROM membership_types;                                  -- reset tiers to exactly three
  DELETE FROM volunteer_signups WHERE shift_id IN (SELECT id FROM volunteer_shifts WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='demo'));
  DELETE FROM volunteer_shifts WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='demo');
  DELETE FROM volunteer_opportunities WHERE legacy_table='demo';
  DELETE FROM events WHERE legacy_table='demo';
  DELETE FROM message_templates WHERE name LIKE 'Demo:%';
  DELETE FROM grants WHERE legacy_table='demo';
  DELETE FROM tasks WHERE notes='demo';
  DELETE FROM pledges WHERE legacy_table='demo';
  DELETE FROM cases WHERE legacy_table='demo';
  DELETE FROM surveys WHERE slug LIKE 'demo-%';                  -- cascades survey_responses
  DELETE FROM lists WHERE name LIKE 'Demo:%';
  DELETE FROM skills WHERE name = ANY(array['Sawyer','Ride Leader','Camp Counselor','First Aid','Trail Design']);
  DELETE FROM certifications WHERE name = ANY(array['Certified Sawyer','Wilderness First Aid']);
  DELETE FROM tags WHERE name = ANY(array['demo_volunteer','demo_major_donor','demo_monthly','demo_board','demo_lapsed']);

  -- Rename the statewide chapter to "All Chapters" (idempotent).
  UPDATE chapters SET name='All Chapters', slug='all-chapters', region='Statewide' WHERE slug='statewide';

  -- ---------------------------------------------------------------------------
  -- chapters: weighted assignment bag (bigger chapters appear more often)
  -- ---------------------------------------------------------------------------
  SELECT id INTO chap_all   FROM chapters WHERE slug='all-chapters';
  SELECT id INTO c_cascades FROM chapters WHERE slug='cascades-to-sound';
  SELECT id INTO c_west     FROM chapters WHERE slug='west-sound';
  SELECT id INTO c_south    FROM chapters WHERE slug='south-sound';
  SELECT id INTO c_central  FROM chapters WHERE slug='central';
  SELECT id INTO c_east     FROM chapters WHERE slug='east';
  SELECT id INTO c_sw       FROM chapters WHERE slug='southwest';
  SELECT id INTO c_methow   FROM chapters WHERE slug='methow';
  SELECT id INTO c_cowlitz  FROM chapters WHERE slug='cowlitz-naches';
  SELECT id INTO c_columbia FROM chapters WHERE slug='columbia-basin';
  SELECT id INTO c_kittitas FROM chapters WHERE slug='kittitas';
  chap_bag := array[
    c_cascades,c_cascades,c_cascades,c_cascades, c_south,c_south,c_south,
    c_west,c_west, c_central,c_central, c_east,c_east, c_sw,c_sw,
    c_methow,c_methow, c_kittitas, c_cowlitz, c_columbia];

  -- ---------------------------------------------------------------------------
  -- catalog: funds
  -- ---------------------------------------------------------------------------
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Annual Fund','ANNUAL',true,'demo') RETURNING id INTO fund_annual;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Trail Building','TRAIL',true,'demo') RETURNING id INTO fund_trails;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Youth Programs','YOUTH',true,'demo') RETURNING id INTO fund_youth;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Land Access & Advocacy','ADVOCACY',true,'demo') RETURNING id INTO fund_advocacy;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Capital Campaign','CAPITAL',true,'demo') RETURNING id INTO fund_capital;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('General Fund','GEN',true,'demo') RETURNING id INTO fund_gen;

  -- ---------------------------------------------------------------------------
  -- catalog: campaigns
  -- ---------------------------------------------------------------------------
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Giving Tuesday 2025',3000000,'active','demo') RETURNING id INTO camp_gt;
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Year-End Appeal 2025',8000000,'active','demo') RETURNING id INTO camp_ye;
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Spring Trail Appeal 2026',5000000,'active','demo') RETURNING id INTO camp_spring;
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Trail-a-thon',2500000,'active','demo') RETURNING id INTO camp_trailathon;
  INSERT INTO campaigns (name, goal_cents, status, legacy_table) VALUES ('Build the Future Capital Campaign',25000000,'active','demo') RETURNING id INTO camp_capital;
  camp_bag := array[camp_gt,camp_ye,camp_spring,camp_trailathon,camp_capital];

  -- ---------------------------------------------------------------------------
  -- catalog: membership tiers (exactly three)
  -- ---------------------------------------------------------------------------
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Basic','basic',5000,'year',1,'demo') RETURNING id INTO mt_basic;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Builder','builder',10000,'year',1,'demo') RETURNING id INTO mt_builder;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Team Epic','epic',50000,'year',1,'demo') RETURNING id INTO mt_epic;
  -- weighted: Basic most common, Team Epic rare
  mt_bag := array[mt_basic,mt_basic,mt_basic,mt_basic,mt_basic,mt_basic, mt_builder,mt_builder,mt_builder, mt_epic];

  -- ---------------------------------------------------------------------------
  -- catalog: skills + certifications
  -- ---------------------------------------------------------------------------
  INSERT INTO skills (name) VALUES ('Sawyer') RETURNING id INTO sk_saw;
  INSERT INTO skills (name) VALUES ('Ride Leader') RETURNING id INTO sk_lead;
  INSERT INTO skills (name) VALUES ('Camp Counselor') RETURNING id INTO sk_counsel;
  INSERT INTO skills (name) VALUES ('First Aid') RETURNING id INTO sk_aid;
  INSERT INTO skills (name) VALUES ('Trail Design') RETURNING id INTO sk_design;
  sk_bag := array[sk_saw,sk_lead,sk_counsel,sk_aid,sk_design];
  INSERT INTO certifications (name) VALUES ('Certified Sawyer') RETURNING id INTO cert_saw;
  INSERT INTO certifications (name) VALUES ('Wilderness First Aid') RETURNING id INTO cert_wfa;

  -- ---------------------------------------------------------------------------
  -- catalog: events — a trail work party (past + upcoming) per regional chapter,
  -- plus camps / clinics / rides / fundraisers
  -- ---------------------------------------------------------------------------
  DECLARE
    ch uuid; chname text; regional uuid[] := array[c_cascades,c_west,c_south,c_central,c_east,c_sw,c_methow,c_cowlitz,c_columbia,c_kittitas];
    regnames text[] := array['Cascades','Kitsap','South Sound','Central','Eastern','Southwest','Methow','Cowlitz-Naches','Columbia Basin','Kittitas'];
  BEGIN
    FOR i IN 1..array_length(regional,1) LOOP
      ch := regional[i]; chname := regnames[i];
      INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
        VALUES ('demo-trailday-past-'||i, chname||' Trail Work Party', 'trail_day','completed',true,40,
                now() - ((30 + i*7) || ' days')::interval, chname||' Trailhead', ch,'demo');
      INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
        VALUES ('demo-trailday-up-'||i, chname||' Trail Work Party', 'trail_day','active',true,40,
                now() + ((7 + i*5) || ' days')::interval, chname||' Trailhead', ch,'demo');
    END LOOP;
  END;
  -- special events (mix of past + upcoming; some paid)
  INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table) VALUES
    ('demo-youth-camp-methow','Summer Youth MTB Camp — Methow','camp','active',true,24, now()+interval '45 days','Winthrop', c_methow,'demo'),
    ('demo-youth-camp-central','Summer Youth MTB Camp — Leavenworth','camp','active',true,24, now()+interval '52 days','Leavenworth', c_central,'demo'),
    ('demo-skills-101-cascades','Intro to MTB Skills Clinic','class','active',true,12, now()+interval '9 days','Duthie Hill', c_cascades,'demo'),
    ('demo-skills-women-south','Women''s Skills Clinic','class','active',true,14, now()+interval '18 days','Swan Creek', c_south,'demo'),
    ('demo-skills-past-east','Intermediate Skills Clinic','class','completed',true,12, now()-interval '40 days','Beacon Hill, Spokane', c_east,'demo'),
    ('demo-group-ride-cascades','Thursday Night Group Ride','event','active',true,30, now()+interval '5 days','Tiger Mountain', c_cascades,'demo'),
    ('demo-group-ride-west','Kitsap Dawn Patrol Ride','event','active',true,20, now()+interval '12 days','Port Gamble', c_west,'demo'),
    ('demo-fall-gala','Fall Fundraiser Gala','fundraiser','active',true,180, now()+interval '65 days','Seattle', chap_all,'demo'),
    ('demo-trailathon-2025','Trail-a-thon 2025','fundraiser','completed',true,250, now()-interval '120 days','Statewide', chap_all,'demo'),
    ('demo-advocacy-summit','Land Access Advocacy Summit','event','active',true,80, now()+interval '30 days','Olympia', chap_all,'demo'),
    ('demo-sawyer-clinic','Sawyer Certification Clinic','education','active',true,16, now()+interval '25 days','Cle Elum', c_kittitas,'demo'),
    ('demo-volunteer-appreciation','Volunteer Appreciation Night','event','completed',true,120, now()-interval '25 days','Wenatchee', c_central,'demo');

  SELECT array_agg(id) INTO evs FROM events WHERE legacy_table='demo';
  -- paid events get a price line + will draw more registrations
  SELECT array_agg(id) INTO ev_paid FROM events WHERE legacy_table='demo' AND event_type IN ('camp','class','fundraiser');
  INSERT INTO event_prices (event_id, label, amount_cents, currency)
    SELECT id, CASE event_type WHEN 'camp' THEN 'Camper' WHEN 'class' THEN 'Clinic' ELSE 'Ticket' END,
           CASE event_type WHEN 'camp' THEN 27500 WHEN 'class' THEN 4500 ELSE 12500 END, 'USD'
    FROM events WHERE legacy_table='demo' AND event_type IN ('camp','class','fundraiser');

  -- ---------------------------------------------------------------------------
  -- catalog: volunteer opportunities + shifts (per regional chapter)
  -- ---------------------------------------------------------------------------
  DECLARE
    ch uuid; opp uuid; regional uuid[] := array[c_cascades,c_west,c_south,c_central,c_east,c_sw,c_methow,c_cowlitz,c_columbia,c_kittitas];
    regnames text[] := array['Cascades','Kitsap','South Sound','Central','Eastern','Southwest','Methow','Cowlitz-Naches','Columbia Basin','Kittitas'];
  BEGIN
    FOR i IN 1..array_length(regional,1) LOOP
      ch := regional[i];
      INSERT INTO volunteer_opportunities (chapter_id, title, type, location, description, needed_count, starts_on, is_active, legacy_table)
        VALUES (ch, regnames[i]||' Trail Crew', 'trail_day', regnames[i]||' Trailhead',
                'Dig, bench, and brush local singletrack with the crew.', 12, current_date + i, true, 'demo')
        RETURNING id INTO opp;
      INSERT INTO volunteer_shifts (opportunity_id, start_at, end_at, capacity)
        VALUES (opp, now() - ((20 + i*3)||' days')::interval, now() - ((20 + i*3)||' days')::interval + interval '4 hours', 12);
      INSERT INTO volunteer_shifts (opportunity_id, start_at, end_at, capacity)
        VALUES (opp, now() + ((10 + i*2)||' days')::interval, now() + ((10 + i*2)||' days')::interval + interval '4 hours', 12);
    END LOOP;
  END;
  SELECT array_agg(id) INTO vshifts FROM volunteer_shifts
    WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='demo');

  -- ---------------------------------------------------------------------------
  -- tags + comms templates
  -- ---------------------------------------------------------------------------
  INSERT INTO tags (name, label) VALUES ('demo_volunteer','Volunteer') RETURNING id INTO tag_vol;
  INSERT INTO tags (name, label) VALUES ('demo_major_donor','Major Donor') RETURNING id INTO tag_major;
  INSERT INTO tags (name, label) VALUES ('demo_monthly','Monthly Donor') RETURNING id INTO tag_monthly;
  INSERT INTO tags (name, label) VALUES ('demo_board','Board Member') RETURNING id INTO tag_board;
  INSERT INTO tags (name, label) VALUES ('demo_lapsed','Lapsed') RETURNING id INTO tag_lapsed;

  INSERT INTO message_templates (name, channel, subject, body) VALUES
    ('Demo: Welcome','email','Welcome to Chonk, {{first_name}}!','Hi {{first_name}},'||chr(10)||'Thanks for joining Chonk Cat Collective. See you on the trails!'),
    ('Demo: Thank You','email','Thank you for your gift, {{first_name}}','Hi {{first_name}},'||chr(10)||'Your support keeps our trails rolling. Thank you!');

  -- ---------------------------------------------------------------------------
  -- people (700) + related records
  -- ---------------------------------------------------------------------------
  FOR i IN 1..700 LOOP
    nm := firsts[1+(i % 66)] || ' ' || lasts[1+((i*17 + i/66) % 48)];
    chpick := chap_bag[1 + (i % array_length(chap_bag,1))];
    INSERT INTO contacts (kind, first_name, last_name, display_name, lifecycle_stage, source, primary_chapter_id, created_at)
      VALUES ('person', firsts[1+(i % 66)], lasts[1+((i*17 + i/66) % 48)], nm, lifecycles[1+(i%5)], 'demo', chpick,
              now() - ((i*13 % 1000)||' days')::interval)
      RETURNING id INTO cid;
    INSERT INTO emails (contact_id, address, is_primary)
      VALUES (cid, lower(regexp_replace(firsts[1+(i%66)]||'.'||lasts[1+((i*17+i/66)%48)],'[^a-z.]','','gi'))||i||'@example.org', true);
    INSERT INTO phones (contact_id, number_e164, is_primary)
      VALUES (cid, '+1206'||lpad((5550000 + i)::text,7,'0'), true);
    -- address for ~half
    IF i % 2 = 0 THEN
      INSERT INTO addresses (contact_id, line1, city, region, postal_code, is_primary)
        VALUES (cid, (100+(i*7)%8900)::text||' '||streets[1+(i%12)]||' St', wa_cities[1+(i%15)], 'WA', (98000+(i%900))::text, true);
    END IF;

    -- donations: ~3/4 of contacts, 3-10 gifts, seasonally spread; recent-weighted
    IF i % 4 <> 0 THEN
      ndon := 3 + (i % 8);
      FOR j IN 1..ndon LOOP
        -- amount: mostly small/mid; occasional major gift for some donors
        IF i % 25 = 0 AND j = 1 THEN
          amt := (array[100000,150000,250000,500000])[1+((i+j) % 4)];   -- major gift
        ELSE
          amt := (array[2500,5000,10000,2500,5000,7500,15000,10000,20000,5000])[1+((i*3+j) % 10)];
        END IF;
        -- ~1/3 of each donor's gifts land in the last 120 days (keeps recent KPIs alive)
        IF j <= 2 THEN
          created := now() - (((i*7 + j*11) % 120) || ' days')::interval;
        ELSE
          created := now() - ((((i*37 + j*97 + i*j*5) % 850) + 20) || ' days')::interval;
        END IF;
        INSERT INTO orders (contact_id, status, currency, total_cents, source, campaign_id, created_at)
          VALUES (cid,'completed','USD',amt,'demo', camp_bag[1+((i+j) % 5)], created) RETURNING id INTO oid;
        INSERT INTO order_items (order_id, kind, amount_cents, fund_id, label)
          VALUES (oid,'donation',amt,(array[fund_annual,fund_trails,fund_youth,fund_advocacy,fund_capital,fund_gen])[1+((i+j) % 6)],'Donation');
        INSERT INTO payments (order_id, contact_id, amount_cents, currency, method, processor, status, net_cents, received_at)
          VALUES (oid,cid,amt,'USD',(array['card','card','card','check','cash'])[1+((i+j)%5)],'mock','completed',amt,created)
          RETURNING id INTO pid;
        INSERT INTO activities (contact_id, type, subject, occurred_at)
          VALUES (cid,'donation','Gift of $'||(amt/100)::text,created);
        -- occasional soft credit (spouse/partner) on a major gift
        IF amt >= 100000 AND j = 1 AND i > 4 THEN
          INSERT INTO soft_credits (payment_id, contact_id, amount_cents)
            SELECT pid, id, amt FROM contacts WHERE source='demo' AND id <> cid ORDER BY display_name LIMIT 1;
        END IF;
      END LOOP;
      IF i % 25 = 0 THEN
        INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_major,'contact',cid) ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    -- memberships: ~2/3, tier-weighted; join dates spread so some lapse; some renew
    IF i % 3 <> 0 THEN
      mjoin := current_date - ((i*40) % 1000);
      INSERT INTO memberships (contact_id, type_id, join_date, start_date, end_date, auto_renew, source)
        VALUES (cid, mt_bag[1+(i % 10)], mjoin, mjoin, mjoin + interval '1 year', (i%3=0),'demo')
        RETURNING id INTO mid;
      -- lapsed members get a tag; long-tenured ones show a renewal (second term)
      IF mjoin + interval '1 year' < now() THEN
        INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_lapsed,'contact',cid) ON CONFLICT DO NOTHING;
        IF i % 5 = 0 THEN
          INSERT INTO memberships (contact_id, type_id, join_date, start_date, end_date, auto_renew, source)
            VALUES (cid, mt_bag[1+(i % 10)], mjoin, (mjoin + interval '1 year')::date, (mjoin + interval '2 years')::date, true,'demo');
        END IF;
      END IF;
    END IF;

    -- event registrations for ~3/4, some checked-in (attended)
    IF i % 4 <> 0 THEN
      INSERT INTO registrations (event_id, contact_id, status, role, source, checked_in_at)
        VALUES (evs[1+(i % array_length(evs,1))], cid,
                (array['registered','registered','attended','waitlisted'])[1+(i%4)],
                (array['participant','participant','volunteer'])[1+(i%3)],'demo',
                CASE WHEN i%3=0 THEN now() - ((i%40)||' days')::interval END);
    END IF;

    -- volunteers (~1/3): tag, skill, shift signup, logged hours, some certs
    IF i % 3 = 0 THEN
      INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_vol,'contact',cid) ON CONFLICT DO NOTHING;
      INSERT INTO volunteer_profiles (contact_id) VALUES (cid) ON CONFLICT DO NOTHING;
      INSERT INTO contact_skills (contact_id, skill_id) VALUES (cid, sk_bag[1+(i%5)]) ON CONFLICT DO NOTHING;
      INSERT INTO volunteer_signups (shift_id, contact_id, checked_in_at)
        VALUES (vshifts[1+(i % array_length(vshifts,1))], cid,
                CASE WHEN i%2=0 THEN now() - ((15 + i%20)||' days')::interval END);
      FOR k IN 0..3 LOOP
        INSERT INTO hours_log (contact_id, hours, source, activity_date, note)
          VALUES (cid, 3+((i+k)%6), 'trail_day', current_date - (k*90 + (i%40)), 'Trail work day');
      END LOOP;
      IF i % 6 = 0 THEN
        INSERT INTO contact_certifications (contact_id, certification_id, issued_at, expires_at, source)
          VALUES (cid, (array[cert_saw,cert_wfa])[1+(i%2)], current_date-200, current_date+500, 'demo');
      END IF;
    END IF;

    -- recurring sustainers (~1/6 → ~115 plans)
    IF i % 6 = 0 THEN
      INSERT INTO recurring_plans (contact_id, amount_cents, currency, frequency, interval_count, processor, status, next_run_at, processor_subscription_id)
        VALUES (cid, (array[1000,1500,2000,2500,5000])[1+(i%5)], 'USD',
                (array['month','month','month','year'])[1+(i%4)], 1, 'mock', 'active',
                now()+((5 + i%25)||' days')::interval, 'sub_demo_'||i);
      INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (tag_monthly,'contact',cid) ON CONFLICT DO NOTHING;
    END IF;

    -- a couple of logged interactions (calls/emails/meetings) for timeline depth
    IF i % 3 = 1 THEN
      INSERT INTO activities (contact_id, type, subject, occurred_at) VALUES
        (cid, (array['call','email','meeting'])[1+(i%3)],
         (array['Membership check-in','Thanked for recent gift','Coffee with chapter lead','Invited to trail day'])[1+(i%4)],
         now() - ((i%60)||' days')::interval);
    END IF;

    -- tasks for admin tied to some contacts
    IF i % 9 = 0 THEN
      INSERT INTO tasks (title, status, priority, due_date, assignee_id, contact_id, created_by, notes) VALUES
        ((array['Call about renewal','Thank-you for recent gift','Invite to trail day','Follow up on pledge','Send year-end statement'])[1+(i%5)],
         'open', (array['low','normal','high'])[1+(i%3)], current_date + ((i%9)-3), admin_uid, cid, admin_uid, 'demo');
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- organizations (shops, sponsors, foundations)
  -- ---------------------------------------------------------------------------
  FOR i IN 1..array_length(orgs,1) LOOP
    INSERT INTO contacts (kind, org_name, display_name, lifecycle_stage, source, primary_chapter_id, created_at)
      VALUES ('organization', orgs[i], orgs[i], (array['donor','prospect','member'])[1+(i%3)], 'demo',
              chap_bag[1+(i % array_length(chap_bag,1))], now() - ((i*30)||' days')::interval)
      RETURNING id INTO cid;
    INSERT INTO emails (contact_id, address, is_primary)
      VALUES (cid, 'giving@'||regexp_replace(lower(orgs[i]),'[^a-z]','','g')||'.example.org', true);
    -- sponsor gifts from orgs
    IF i % 2 = 0 THEN
      amt := (array[250000,500000,100000,1000000])[1+(i%4)];
      created := now() - ((i*20 % 400)||' days')::interval;
      INSERT INTO orders (contact_id, status, currency, total_cents, source, campaign_id, created_at)
        VALUES (cid,'completed','USD',amt,'demo',camp_capital,created) RETURNING id INTO oid;
      INSERT INTO order_items (order_id, kind, amount_cents, fund_id, label) VALUES (oid,'donation',amt,fund_capital,'Corporate sponsorship');
      INSERT INTO payments (order_id, contact_id, amount_cents, currency, method, processor, status, net_cents, received_at)
        VALUES (oid,cid,amt,'USD','check','mock','completed',amt,created);
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- grants pipeline (real-ish funders)
  -- ---------------------------------------------------------------------------
  INSERT INTO grants (name, grantor, program, status, amount_requested_cents, amount_awarded_cents, fund_id, submitted_date, decision_date, report_due_date, legacy_table) VALUES
    ('2026 Trail Stewardship','REI Cooperative Action Fund','Trail Building','awarded',5000000,4500000,fund_trails,current_date-120,current_date-60,current_date+90,'demo'),
    ('Youth MTB Access','WA State Recreation & Conservation Office','Youth Programs','reporting',3000000,2500000,fund_youth,current_date-200,current_date-150,current_date+20,'demo'),
    ('Singletrack Expansion','Yakima Valley Community Foundation','Trail Building','applied',7500000,0,fund_trails,current_date-25,NULL,NULL,'demo'),
    ('Adaptive MTB Program','Chonk Health Foundation','Youth Programs','prospect',4000000,0,fund_youth,NULL,NULL,NULL,'demo'),
    ('Trail Signage Initiative','Local REI Store Grant','Trail Building','declined',1500000,0,fund_trails,current_date-90,current_date-30,NULL,'demo'),
    ('2025 Camp Scholarships','Bezos Family Foundation','Youth Programs','closed',2000000,2000000,fund_youth,current_date-400,current_date-350,current_date-30,'demo'),
    ('Land Access Legal Fund','Cascadia Law Group Foundation','Land Access & Advocacy','awarded',1200000,1200000,fund_advocacy,current_date-160,current_date-110,current_date+60,'demo'),
    ('Duthie Hill Renovation','King County Parks Levy','Capital Campaign','reporting',9000000,8000000,fund_capital,current_date-240,current_date-190,current_date+15,'demo'),
    ('Methow Community Trails','Methow Conservancy','Trail Building','applied',3500000,0,fund_trails,current_date-40,NULL,NULL,'demo'),
    ('Wildfire Recovery — Trails','WA Dept. of Natural Resources','Trail Building','prospect',6000000,0,fund_trails,NULL,NULL,NULL,'demo'),
    ('Ride Leader Training','Boeing Employees Community Fund','Youth Programs','awarded',800000,800000,fund_youth,current_date-300,current_date-260,current_date-90,'demo'),
    ('Advocacy Capacity Building','Microsoft Philanthropies','Land Access & Advocacy','applied',2500000,0,fund_advocacy,current_date-15,NULL,NULL,'demo'),
    ('Trailhead Restrooms','Kittitas County Parks','Capital Campaign','declined',1800000,0,fund_capital,current_date-130,current_date-70,NULL,'demo'),
    ('Bridge & Boardwalk Repair','National Forest Foundation','Trail Building','awarded',4200000,3800000,fund_trails,current_date-180,current_date-140,current_date+45,'demo'),
    ('Inclusive Trails Study','Amazon in the Community','Land Access & Advocacy','reporting',1500000,1500000,fund_advocacy,current_date-210,current_date-170,current_date+10,'demo');

  -- ---------------------------------------------------------------------------
  -- pledges (multi-installment) for ~30 donors
  -- ---------------------------------------------------------------------------
  INSERT INTO pledges (contact_id, amount_cents, installments, frequency, start_date, fund_id, notes, status, legacy_table)
  SELECT id, (array[120000,240000,60000,600000])[1+(rn::int%4)], 12, 'month',
         (current_date - ((rn::int%6)||' months')::interval)::date, fund_trails, 'Annual trail pledge', 'active', 'demo'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' AND kind='person' ORDER BY display_name LIMIT 30) c;
  INSERT INTO pledge_installments (pledge_id, seq, due_date, amount_cents, status, paid_date)
  SELECT p.id, gs, (p.start_date + (gs-1) * interval '1 month')::date, p.amount_cents/12,
         CASE WHEN (p.start_date + (gs-1)*interval '1 month')::date <= current_date THEN 'paid' ELSE 'pending' END,
         CASE WHEN (p.start_date + (gs-1)*interval '1 month')::date <= current_date THEN (p.start_date + (gs-1)*interval '1 month')::date END
  FROM pledges p CROSS JOIN generate_series(1,12) gs WHERE p.legacy_table='demo';

  -- ---------------------------------------------------------------------------
  -- cases (~25)
  -- ---------------------------------------------------------------------------
  INSERT INTO cases (contact_id, case_type_id, subject, status, priority, assignee_id, details, legacy_table)
  SELECT c.id, (SELECT id FROM case_types ORDER BY random() LIMIT 1),
    (array['Membership renewal question','Trail access concern','Scholarship application','Volunteer waiver follow-up','Refund request','Lost membership card','Event accommodation request'])[1+(rn::int % 7)],
    (array['open','open','open','resolved','closed'])[1+(rn::int % 5)],
    (array['low','normal','high'])[1+(rn::int % 3)], admin_uid, 'Follow up as needed.', 'demo'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' AND kind='person' ORDER BY display_name LIMIT 25) c;

  -- ---------------------------------------------------------------------------
  -- moves-management pipeline (~30 opportunities)
  -- ---------------------------------------------------------------------------
  INSERT INTO opportunities (contact_id, owner_id, title, stage, status, amount_cents, probability,
                             expected_close, fund_id, next_action, next_action_date, closed_at, notes)
  SELECT c.id, admin_uid,
    (array['Major gift ask','Capital campaign lead','Planned gift conversation','Board matching gift','Corporate sponsorship'])[1+(rn::int % 5)],
    (array['identification','qualification','cultivation','solicitation','stewardship'])[1+(rn::int % 5)],
    CASE WHEN rn::int % 9 = 0 THEN 'won' WHEN rn::int % 13 = 0 THEN 'lost' ELSE 'open' END,
    (array[500000,1000000,2500000,250000,5000000])[1+(rn::int % 5)],
    (array[10,25,50,75,90])[1+(rn::int % 5)],
    current_date + (rn::int % 90), fund_capital,
    'Schedule follow-up call', current_date + (rn::int % 14),
    CASE WHEN rn::int % 9 = 0 THEN now() - (rn::int % 60 || ' days')::interval END,
    'Cultivating toward a year-end ask.'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' ORDER BY display_name LIMIT 30) c;

  -- ---------------------------------------------------------------------------
  -- comms: campaign sends + open/click events (for analytics)
  -- ---------------------------------------------------------------------------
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
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='demo' AND kind='person' ORDER BY created_at DESC LIMIT 300) c
  JOIN LATERAL (SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1) e ON true
  CROSS JOIN (SELECT id, subject FROM message_templates WHERE name IN ('Demo: Spring Newsletter','Demo: Year-End Appeal')) t;

  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT id, 'open', NULL, opened_at FROM email_sends WHERE opened_at IS NOT NULL AND to_email LIKE '%@example.org';
  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT es.id, 'click',
    (array['https://chonkcrm.com/events','https://chonkcrm.com/donate','https://chonkcrm.com/volunteer'])[1+((row_number() OVER ())::int % 3)],
    es.clicked_at
  FROM email_sends es WHERE es.clicked_at IS NOT NULL AND es.to_email LIKE '%@example.org';

  -- ---------------------------------------------------------------------------
  -- surveys + petition
  -- ---------------------------------------------------------------------------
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
    jsonb_build_object('q1',(array['Weekly','Monthly','A few times a year','Rarely'])[1+(c.rn::int%4)],
      'q2', to_jsonb(array[(array['Trail days','Youth camps','Skills clinics','Advocacy'])[1+(c.rn::int%4)]]),
      'q3','More flow trails please'),
    '', now()-((c.rn::int%15)::text||' days')::interval
  FROM (SELECT id, display_name, row_number() OVER () rn FROM contacts WHERE source='demo' AND kind='person' ORDER BY display_name LIMIT 80) c
  CROSS JOIN (SELECT id FROM surveys WHERE slug='demo-rider-survey') sv;

  INSERT INTO survey_responses (survey_id, contact_id, display_name, email, answers, comment, submitted_at)
  SELECT sv.id, c.id, c.display_name,
    COALESCE((SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),''),
    '{}'::jsonb,
    (array['Trails are vital to our community!','Keep public lands open','Love riding here',''])[1+(c.rn::int%4)],
    now()-((c.rn::int%19)::text||' days')::interval
  FROM (SELECT id, display_name, row_number() OVER () rn FROM contacts WHERE source='demo' AND kind='person' ORDER BY display_name LIMIT 140) c
  CROSS JOIN (SELECT id FROM surveys WHERE slug='demo-protect-trails') sv;

  -- ---------------------------------------------------------------------------
  -- segment + automations + donor tier ladder
  -- ---------------------------------------------------------------------------
  INSERT INTO lists (name, description, kind, filter)
    VALUES ('Demo: $1,000+ Donors','Lifetime giving of $1,000 or more','smart','{"giving_total_gte":100000}'::jsonb)
    RETURNING id INTO seg_major;

  INSERT INTO automation_rules (name, description, trigger, conditions, actions)
    VALUES ('Demo: Large gift → tag major donor','Tag donors who give $500 or more','donation.completed',
      '[{"field":"amount_cents","op":"gte","value":50000}]'::jsonb,
      ('[{"type":"add_tag","tag_id":"'||tag_major||'"}]')::jsonb);

  INSERT INTO automation_rules (name, description, trigger, segment_id, conditions, actions, backfill)
    VALUES ('Demo: $1,000+ donors → Team Epic tier','Upgrade lifetime major donors and steward them','segment.entered',
      seg_major, '[]'::jsonb,
      ('[{"type":"change_membership","type_id":"'||mt_epic||'"},{"type":"add_tag","tag_id":"'||tag_major||'"}]')::jsonb,
      false);

  INSERT INTO tier_ladders (name, description)
    VALUES ('Demo: Donor Levels','Assign membership tier by giving this calendar year') RETURNING id INTO ladder_donor;
  INSERT INTO tier_levels (ladder_id, position, name, filter, membership_type_id, is_default) VALUES
    (ladder_donor, 0, 'Team Epic', '{"window":"this_year","window_giving_gte":50000}'::jsonb, mt_epic,    false),
    (ladder_donor, 1, 'Builder',   '{"window":"this_year","window_giving_gte":10000}'::jsonb, mt_builder, false),
    (ladder_donor, 2, 'Basic',     '{}'::jsonb,                                              mt_basic,   true);

  RAISE NOTICE 'Demo seed complete: ~700 people + orgs, gifts, memberships (Basic/Builder/Team Epic), recurring, events, volunteers, grants, pledges, cases, pipeline, comms, surveys.';
END $$;
