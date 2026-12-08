-- Bulk historical seed for CHONK 🐈 — a deliberately silly, cat-themed CRM full of
-- joke placeholder content so people focus on the FEATURES, not the data. It's a
-- generic nonprofit/CRM dataset (members, giving, memberships, events, volunteers,
-- grants, pledges, pipeline, comms) dressed up as a cat club. No real org, no
-- mountain biking, no trails — just cats being cats. ~5,000 cats with ~12 YEARS of
-- history so dashboards and trend graphs have years of data to render.
--
-- Idempotent: re-running wipes the previous bulk set (tagged source/legacy_table
-- ='bulkseed') and rebuilds. This is the canonical seed — run it locally and on the
-- deployed (Neon) DB alike.
--
-- Run:  psql "$DATABASE_URL" -f db/bulk_seed.sql
--   or: docker exec -i chonk-postgres-1 psql -U chonk -d chonk < db/bulk_seed.sql

\set ON_ERROR_STOP on

DO $$
DECLARE
  N              int := 5000;
  SPAN_DAYS      int := 12 * 365;
  -- chapters ("clowders")
  chap_all uuid;
  c_sunbeam uuid; c_boxfort uuid; c_zoomies uuid; c_loaf uuid; c_scratch uuid;
  c_toebean uuid; c_catnip uuid; c_hairball uuid; c_windowsill uuid; c_purr uuid;
  chap_bag uuid[];
  regional uuid[]; regnames text[];
  -- catalog
  fund_catnip uuid; fund_treats uuid; fund_vet uuid; fund_box uuid; fund_adopt uuid; fund_gen uuid;
  fund_bag uuid[];
  mt_basic uuid; mt_builder uuid; mt_epic uuid; mt_bag uuid[];
  camp_bag uuid[]; cmp uuid;
  evs uuid[]; ev_paid uuid[]; vshifts uuid[];
  admin_uid uuid;
  -- cat name pools (indexed by array_length below, so add freely). 120 x 90 =
  -- 10,800 combos → much more realistic variety than a short list repeated.
  firsts text[] := array[
    'Mittens','Whiskers','Shadow','Smokey','Boots','Socks','Patches','Domino','Oreo','Felix',
    'Simba','Luna','Cleo','Nala','Salem','Binx','Jasper','Milo','Ginger','Pepper',
    'Clover','Hazel','Olive','Poppy','Maple','Willow','Rusty','Dusty','Cosmo','Zorro',
    'Bandit','Pounce','Biscuit','Noodle','Pumpkin','Waffles','Mochi','Pickles','Tofu','Bean',
    'Marshmallow','Peanut','Butterscotch','Nugget','Dumpling','Tater','Meatball','Sushi','Gravy','Biscotti',
    'Cannoli','Muffin','Cupcake','Pancake','Taco','Nacho','Cheddar','Toast','Bagel','Pretzel',
    'Churro','Pudding','Jellybean','Ravioli','Gnocchi','Pesto','Basil','Clementine','Mango','Kiwi',
    'Papaya','Truffle','Caramel','Toffee','Fudge','Mocha','Latte','Espresso','Cookie','Brownie',
    'Honey','Sugar','Cinnamon','Nutmeg','Saffron','Peaches','Plum','Cherry','Berry','Custard',
    'Chonk','Waddles','Snickers','Zoomies','Pawsley','Biscat','Tiny','Biggie','Smalls','Moose',
    'Bear','Pippin','Wiggles','Floof','Loki','Thor','Zeus','Apollo','Atlas','Orion',
    'Leo','Nova','Comet','Eclipse','Pharaoh','Duchess','Baron','Admiral','Gizmo','Reggie'];
  lasts text[]  := array[
    'Pawsworth','Whiskerton','Fluffington','Clawford','Purrkins','Mittens','Scratchley','Furbottom','Meowley','Tabbington',
    'Snugglesworth','Biscuits','Chonkington','Pounceworthy','Hairball','Napworth','Zoomington','Catsby','Purrsalot','Whiskerstein',
    'McFluff','Von Scratch','Paws','Toebeans','Floofson','Kibbleton','Litterton','Purrington','Cattington','Mewington',
    'Boopsnoot','Breadloaf','Croissant','Marmalade','Sprinkles','Thunderpaws','Whiskerby','Clawson','Furguson','Pawdrey',
    'Meowgan','Catson','Purrez','Scratchowski','Fuzzgerald','Pawlentino','Chonksley','Nipsworth','Boopkins','Snifflepaw',
    'Murdermittens','Biscuitbottom','Floofernutter','Pawficer','Whiskerfield','Catzenberg','Purrlock','Scratchowitz','Meowsers','Tumblewhisker',
    'Grumblepurr','Snoozington','Loafman','Zoomquist','Cuddlebug','Yowlerton','Hissington','Biteworth','Napstable','Clawdia',
    'Purrlington','Whiskermeyer','Pounceabella','Toeworth','Beanington','Scratchmore','Meowington','Puddington','Chonkenstein','Snackwell',
    'Tabbyson','Purrcival','Whiskeroux','Catloaf','Mittensby','Pawlendale','Nipsley','Boxworth','Snackington','Floofenpaw',
    'Zoomsalot'];  -- 91 lasts: coprime to 120 firsts so first/last indices decorrelate
  lifecycles text[] := array['donor','member','volunteer','prospect','lapsed'];
  cities text[] := array['Catattle','Meowlington','Pawtland','Whiskerton','Litter Rock','Napville','Purrlando','Tabbyton','Chonkford','Hissboro','Mewberg','Cuddlewick','Boxton','Snugglefield','Yarnwood'];
  streets text[] := array['Sunbeam','Catnip','Windowsill','Yarn','Whisker','Litterbox','Zoomie','Kibble','Tuna','Napnook','Cardboard','Toe Bean'];
  orgs text[] := array[
    'Whisker Pet Supply','The Cat Café','Purrfect Grooming Co','Nine Lives Vet Clinic','Feline Health Foundation',
    'Friskies Family Foundation','Catnip Valley Foundation','Fancy Feast Trust','Temptations Giving','Hairball Brewery',
    'Scratch & Sniff Co','Litterbox Supply Inc','Cardboard Box Depot','Bank of Treats','Sunbeam Realty',
    'Toe Bean Bakery','Boeing Cat Fund','Microsoft Meowing','Amazon Purr Trust','Kibble Kingdom',
    'Yarn & Co','Catscadia Law Group','Kitten Mittens Co.','Alpine Floof Co.','Ridgeline Litter Realty'];
  breeds text[] := array[
    'Tabby','Maine Coon','Siamese','Ragdoll','Persian','Bengal','Sphynx','Orange Tabby','Tuxedo','Calico',
    'Void (Solid Black)','Russian Blue','British Shorthair','Scottish Fold','Munchkin','Chonky Shorthair',
    'Dumpster Gremlin','Business-Casual Tux','Discount Leopard','Single Brain Cell'];
  tricks text[] := array[
    'High Five','Sit','Fetch a Hair Tie','Zoomies on Command','Toilet Trained','Opens Doors',
    'Plays Dead for Treats','Knocks Things Off Tables','Comes When Ignored','Advanced Loafing'];
  trainings text[] := array[
    'Graduated Zoomies 101','Certified Lap Warmer','Mastered the 3am Wall Scream','Elite Box Sitting diploma',
    'Passed Litter Box Etiquette','Pro-level Bird Watching (TV)','Knocked 12 cups off a table (club record)',
    'Learned to open the treat cabinet','Completed Sunbeam Relocation training','Honorary Keyboard Sitter'];
  cid uuid; oid uuid; pid uuid; mid uuid;
  i int; j int; k int; t int; yrs int; ndon int; amt int; base int;
  created timestamptz; tenure interval; gdate timestamptz; frac double precision;
  term_start date; nm text; chpick uuid;
BEGIN
  SELECT id INTO admin_uid FROM users WHERE email='admin@chonk.local' LIMIT 1;

  -- ---------------------------------------------------------------------------
  -- Rename the seeded chapters to silly cat "clowders" (idempotent, keyed by the
  -- original slugs so this works no matter how many times it runs).
  -- ---------------------------------------------------------------------------
  UPDATE chapters SET name='All Clowders',        region='Everywhere cats nap' WHERE slug IN ('all-chapters','statewide');
  UPDATE chapters SET name='Sunbeam Society',      region='Warmest windowsills'  WHERE slug='cascades-to-sound';
  UPDATE chapters SET name='Box Fort Brigade',     region='Cardboard district'   WHERE slug='west-sound';
  UPDATE chapters SET name='Midnight Zoomies Club',region='3am territory'        WHERE slug='south-sound';
  UPDATE chapters SET name='The Loaf Lounge',      region='Bread-shaped quarter' WHERE slug='central';
  UPDATE chapters SET name='Scratching Post Posse',region='Upholstery hills'     WHERE slug='east';
  UPDATE chapters SET name='Toe Bean Township',    region='Jellybean flats'      WHERE slug='southwest';
  UPDATE chapters SET name='Catnip Gardens',       region='The herb district'    WHERE slug='methow';
  UPDATE chapters SET name='Hairball Heights',     region='Upper coughlands'     WHERE slug='cowlitz-naches';
  UPDATE chapters SET name='Windowsill Watchers',  region='Bird-TV borough'      WHERE slug='columbia-basin';
  UPDATE chapters SET name='Purr Valley',          region='Rumble country'       WHERE slug='kittitas';

  -- ---------------------------------------------------------------------------
  -- custom field defs for the cat profile (so breed/tricks/etc. render in the UI).
  -- Replaces the old merch/volunteer sample fields.
  -- ---------------------------------------------------------------------------
  DELETE FROM custom_field_defs WHERE entity_type='contact' AND key IN ('shirt_size','trail_skills');
  INSERT INTO custom_field_defs (entity_type, field_group, key, label, data_type, options) VALUES
    ('contact','Cat Profile','breed','Breed','select',
      '["Tabby","Maine Coon","Siamese","Ragdoll","Persian","Bengal","Sphynx","Orange Tabby","Tuxedo","Calico","Void (Solid Black)","Russian Blue","British Shorthair","Scottish Fold","Munchkin","Chonky Shorthair","Dumpster Gremlin","Business-Casual Tux","Discount Leopard","Single Brain Cell"]'::jsonb),
    ('contact','Cat Profile','tricks','Tricks Learned','multiselect',
      '["High Five","Sit","Fetch a Hair Tie","Zoomies on Command","Toilet Trained","Opens Doors","Plays Dead for Treats","Knocks Things Off Tables","Comes When Ignored","Advanced Loafing"]'::jsonb),
    ('contact','Cat Profile','collar_size','Collar Size','select','["S","M","L","Chonk"]'::jsonb),
    ('contact','Cat Profile','training','Training Achievement','text','[]'::jsonb)
  ON CONFLICT (entity_type, key) DO UPDATE
    SET label=EXCLUDED.label, data_type=EXCLUDED.data_type, options=EXCLUDED.options, field_group=EXCLUDED.field_group;

  -- ---------------------------------------------------------------------------
  -- idempotent cleanup of prior bulkseed data (FK-safe order; most cascade off
  -- contacts). The contact-linked email_sends delete catches earlier runs on any
  -- email domain.
  -- ---------------------------------------------------------------------------
  DELETE FROM email_sends WHERE contact_id IN (SELECT id FROM contacts WHERE source='bulkseed');
  DELETE FROM email_sends WHERE to_email LIKE '%@chonkmail.example' OR to_email LIKE '%@meowtain.example' OR to_email LIKE '%@evg.example';
  DELETE FROM contacts WHERE source='bulkseed';
  DELETE FROM memberships WHERE source='bulkseed';
  DELETE FROM membership_types WHERE legacy_table='bulkseed';
  DELETE FROM volunteer_signups WHERE shift_id IN (SELECT id FROM volunteer_shifts WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='bulkseed'));
  DELETE FROM volunteer_shifts WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='bulkseed');
  DELETE FROM volunteer_opportunities WHERE legacy_table='bulkseed';
  DELETE FROM events WHERE legacy_table='bulkseed';
  DELETE FROM grants WHERE legacy_table='bulkseed';
  DELETE FROM pledges WHERE legacy_table='bulkseed';
  DELETE FROM surveys WHERE slug LIKE 'bulk-%';
  DELETE FROM campaigns WHERE legacy_table='bulkseed';
  DELETE FROM funds WHERE legacy_table='bulkseed';

  -- ---------------------------------------------------------------------------
  -- chapter handles → weighted assignment bag
  -- ---------------------------------------------------------------------------
  SELECT id INTO chap_all    FROM chapters WHERE slug IN ('all-chapters','statewide') ORDER BY slug LIMIT 1;
  SELECT id INTO c_sunbeam   FROM chapters WHERE slug='cascades-to-sound';
  SELECT id INTO c_boxfort   FROM chapters WHERE slug='west-sound';
  SELECT id INTO c_zoomies   FROM chapters WHERE slug='south-sound';
  SELECT id INTO c_loaf      FROM chapters WHERE slug='central';
  SELECT id INTO c_scratch   FROM chapters WHERE slug='east';
  SELECT id INTO c_toebean   FROM chapters WHERE slug='southwest';
  SELECT id INTO c_catnip    FROM chapters WHERE slug='methow';
  SELECT id INTO c_hairball  FROM chapters WHERE slug='cowlitz-naches';
  SELECT id INTO c_windowsill FROM chapters WHERE slug='columbia-basin';
  SELECT id INTO c_purr      FROM chapters WHERE slug='kittitas';
  chap_bag := array[
    c_sunbeam,c_sunbeam,c_sunbeam,c_sunbeam, c_zoomies,c_zoomies,c_zoomies,
    c_boxfort,c_boxfort, c_loaf,c_loaf, c_scratch,c_scratch, c_toebean,c_toebean,
    c_catnip,c_catnip, c_purr, c_hairball, c_windowsill];
  regional := array[c_sunbeam,c_boxfort,c_zoomies,c_loaf,c_scratch,c_toebean,c_catnip,c_hairball,c_windowsill,c_purr];
  regnames := array['Sunbeam','Box Fort','Midnight Zoomies','Loaf Lounge','Scratching Post','Toe Bean','Catnip Gardens','Hairball Heights','Windowsill','Purr Valley'];

  -- ---------------------------------------------------------------------------
  -- catalog: funds / campaigns / tiers (all tagged bulkseed)
  -- ---------------------------------------------------------------------------
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Catnip Fund','CATNIP-B',true,'bulkseed') RETURNING id INTO fund_catnip;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Treat Jar Fund','TREAT-B',true,'bulkseed') RETURNING id INTO fund_treats;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Vet Care Fund','VET-B',true,'bulkseed') RETURNING id INTO fund_vet;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Cardboard Box Fund','BOX-B',true,'bulkseed') RETURNING id INTO fund_box;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('Adoption Program','ADOPT-B',true,'bulkseed') RETURNING id INTO fund_adopt;
  INSERT INTO funds (name, code, is_deductible, legacy_table) VALUES ('General Kibble Fund','GEN-B',true,'bulkseed') RETURNING id INTO fund_gen;
  fund_bag := array[fund_catnip,fund_treats,fund_vet,fund_box,fund_adopt,fund_gen];

  camp_bag := array[]::uuid[];
  FOR t IN 0..11 LOOP
    INSERT INTO campaigns (name, goal_cents, status, legacy_table)
      VALUES ('Year-End Treat Drive '||(extract(year from now())::int - t),
              5000000, CASE WHEN t=0 THEN 'active' ELSE 'ended' END, 'bulkseed')
      RETURNING id INTO cmp;
    camp_bag := camp_bag || cmp;
  END LOOP;

  -- Three membership tiers by chonk level. `tier` codes stay basic/builder/epic.
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Kitten','basic',5000,'year',1,'bulkseed') RETURNING id INTO mt_basic;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Housecat','builder',10000,'year',1,'bulkseed') RETURNING id INTO mt_builder;
  INSERT INTO membership_types (name, tier, price_cents, duration_unit, duration_interval, legacy_table) VALUES ('Absolute Chonk','epic',50000,'year',1,'bulkseed') RETURNING id INTO mt_epic;
  mt_bag := array[mt_basic,mt_basic,mt_basic,mt_basic,mt_basic,mt_basic, mt_builder,mt_builder,mt_builder, mt_epic];

  -- ---------------------------------------------------------------------------
  -- catalog: ~240 historical events — adoption fairs + grooming clinics per
  -- clowder per year for 12 years, plus an annual treat gala. All generic cat fun.
  -- ---------------------------------------------------------------------------
  FOR t IN 0..11 LOOP
    FOR i IN 1..array_length(regional,1) LOOP
      INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
        VALUES ('bulk-adopt-'||t||'-'||i, regnames[i]||' Adoption Fair '||(extract(year from now())::int - t),
                'event','completed',true,40,
                now() - ((t*365 + 30 + i*7) || ' days')::interval, regnames[i]||' Cat Café', regional[i],'bulkseed');
      IF i % 2 = 0 THEN
        INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
          VALUES ('bulk-groom-'||t||'-'||i, regnames[i]||' Grooming & Zoomies Clinic '||(extract(year from now())::int - t),
                  'class','completed',true,16,
                  now() - ((t*365 + 120 + i*5) || ' days')::interval, regnames[i]||' Catio', regional[i],'bulkseed');
      END IF;
    END LOOP;
    INSERT INTO events (slug, title, event_type, status, is_public, capacity, start_at, location, chapter_id, legacy_table)
      VALUES ('bulk-gala-'||t,'Annual Treat Gala '||(extract(year from now())::int - t),'fundraiser',
              'completed',true,200, now() - ((t*365 + 60) || ' days')::interval,'Catattle Grand Cattery', chap_all,'bulkseed');
  END LOOP;
  SELECT array_agg(id) INTO evs FROM events WHERE legacy_table='bulkseed';
  INSERT INTO event_prices (event_id, label, amount_cents, currency)
    SELECT id, CASE event_type WHEN 'class' THEN 'Clinic seat' ELSE 'Ticket' END,
           CASE event_type WHEN 'class' THEN 4500 ELSE 12500 END, 'USD'
    FROM events WHERE legacy_table='bulkseed' AND event_type IN ('class','fundraiser');

  -- UPCOMING active public events (the ones above are all completed/past), so the
  -- public /events index + member portal have real things to register for.
  -- (Registrations are added at the very end, once contacts exist.)
  INSERT INTO events (slug,title,event_type,status,is_public,capacity,start_at,location,chapter_id,legacy_table) VALUES
    ('bulk-up-adoption','Kitten Adoption Fair — Spring','event','active',true,60, now()+interval '14 days','Catattle Cat Café', chap_all,'bulkseed'),
    ('bulk-up-boxfort', 'Box Fort Building Day',        'event','active',true,30, now()+interval '10 days','Box Fort Brigade HQ', c_boxfort,'bulkseed'),
    ('bulk-up-zoomies', 'Advanced Zoomies Workshop',    'class','active',true,16, now()+interval '21 days','Midnight Zoomies Arena', c_zoomies,'bulkseed'),
    ('bulk-up-grooming','Grooming 101 Clinic',          'class','active',true,16, now()+interval '40 days','Purrfect Grooming Co', c_sunbeam,'bulkseed'),
    ('bulk-up-social',  'Catnip Social & Mixer',        'event','active',true,80, now()+interval '30 days','The Loaf Lounge', c_loaf,'bulkseed'),
    ('bulk-up-gala',    'Annual Treat Gala 2027',       'fundraiser','active',true,200, now()+interval '60 days','Catattle Grand Cattery', chap_all,'bulkseed');
  INSERT INTO event_prices (event_id,label,amount_cents,currency)
    SELECT id, CASE event_type WHEN 'fundraiser' THEN 'Gala ticket' ELSE 'Seat' END,
           CASE slug WHEN 'bulk-up-gala' THEN 12500 WHEN 'bulk-up-zoomies' THEN 2500 WHEN 'bulk-up-grooming' THEN 2000 ELSE 1500 END, 'USD'
    FROM events WHERE slug IN ('bulk-up-zoomies','bulk-up-grooming','bulk-up-social','bulk-up-gala');

  -- A kids' (kittens') summer camp: multi-day SESSIONS + a custom REGISTRATION FORM
  -- (child info + allergies + t-shirt + a liability WAIVER). Demonstrates the whole
  -- configurable-registration feature.
  INSERT INTO events (slug,title,event_type,status,is_public,capacity,start_at,end_at,location,chapter_id,legacy_table,config) VALUES
    ('bulk-up-camp','Kitten Summer Camp','camp','active',true,24,
     now()+interval '45 days', now()+interval '49 days','Catnip Gardens Day Camp', c_catnip,'bulkseed',
     jsonb_build_object('registration_fields', jsonb_build_array(
       jsonb_build_object('id','kcname','type','short_text','props', jsonb_build_object('label','Kitten''s name','required',true)),
       jsonb_build_object('id','kcage','type','number','props', jsonb_build_object('label','Age (months)','required',true)),
       jsonb_build_object('id','kcemerg','type','short_text','props', jsonb_build_object('label','Emergency contact & phone','required',true)),
       jsonb_build_object('id','kcallerg','type','long_text','props', jsonb_build_object('label','Allergies / medical notes')),
       jsonb_build_object('id','kcshirt','type','dropdown','props', jsonb_build_object('label','T-shirt size','options', jsonb_build_array('XS','S','M','L'))),
       jsonb_build_object('id','kcwaiver','type','waiver','props', jsonb_build_object('label','Liability Waiver','text','I release Chonk Cat Collective from all liability for zoomies, scratches, and spontaneous naps during camp. I confirm my kitten is current on shots and snacks.'))
     )));
  INSERT INTO event_occurrences (event_id, start_at, end_at, capacity, location)
  SELECT e.id, (current_date + 45 + g)::timestamptz + interval '9 hours',
               (current_date + 45 + g)::timestamptz + interval '15 hours', 24, 'Catnip Gardens Day Camp'
  FROM (SELECT id FROM events WHERE slug='bulk-up-camp') e CROSS JOIN generate_series(0,4) g;

  -- ---------------------------------------------------------------------------
  -- catalog: volunteer opportunities ("cuddle crews") + shifts, with history
  -- ---------------------------------------------------------------------------
  DECLARE opp uuid;
  BEGIN
    FOR i IN 1..array_length(regional,1) LOOP
      INSERT INTO volunteer_opportunities (chapter_id, title, type, location, description, needed_count, starts_on, is_active, legacy_table)
        VALUES (regional[i], regnames[i]||' Cuddle Crew', 'event', regnames[i]||' Cat Café',
                'Socialize kittens, scoop litter boxes, and hand out treats with the crew.', 12, current_date + i, true, 'bulkseed')
        RETURNING id INTO opp;
      FOR t IN 0..3 LOOP
        INSERT INTO volunteer_shifts (opportunity_id, start_at, end_at, capacity)
          VALUES (opp, now() - ((t*120 + 20 + i*3)||' days')::interval,
                  now() - ((t*120 + 20 + i*3)||' days')::interval + interval '4 hours', 12);
      END LOOP;
      INSERT INTO volunteer_shifts (opportunity_id, start_at, end_at, capacity)
        VALUES (opp, now() + ((10 + i*2)||' days')::interval, now() + ((10 + i*2)||' days')::interval + interval '4 hours', 12);
    END LOOP;
  END;
  SELECT array_agg(id) INTO vshifts FROM volunteer_shifts
    WHERE opportunity_id IN (SELECT id FROM volunteer_opportunities WHERE legacy_table='bulkseed');

  INSERT INTO message_templates (name, channel, subject, body) VALUES
    ('Chonk: Treat Appeal','email','Help us fill the treat jar 🐾',
     '<html><body><p>Dear {{first_name}}, please <a href="https://chonk.example/donate">chip in some treats today</a>.</p></body></html>'),
    ('Chonk: Newsletter','email','This month at the cattery 🐈',
     '<html><body><h1>Hi {{first_name}}</h1><p><a href="https://chonk.example/events">See upcoming adoption fairs</a>.</p></body></html>')
  ON CONFLICT DO NOTHING;

  -- ---------------------------------------------------------------------------
  -- cats (N) + 12 years of related history
  -- ---------------------------------------------------------------------------
  FOR i IN 1..N LOOP
    created := now() - ((((N - i)::bigint * SPAN_DAYS) / N) + (i % 150) || ' days')::interval;
    tenure  := now() - created;
    nm := firsts[1+(i % array_length(firsts,1))] || ' ' || lasts[1+((i*17 + i/7) % array_length(lasts,1))];
    chpick := chap_bag[1 + (i % array_length(chap_bag,1))];

    INSERT INTO contacts (kind, first_name, last_name, display_name, lifecycle_stage, source, primary_chapter_id, created_at, custom)
      VALUES ('person', firsts[1+(i % array_length(firsts,1))], lasts[1+((i*17 + i/7) % array_length(lasts,1))], nm, lifecycles[1+(i%5)], 'bulkseed', chpick, created,
        jsonb_build_object(
          'breed', breeds[1+(i % array_length(breeds,1))],
          'tricks', to_jsonb(array[ tricks[1+(i % 10)], tricks[1+((i*3+1) % 10)] ]),
          'collar_size', (array['S','M','L','Chonk'])[1+(i%4)],
          'training', trainings[1+(i % array_length(trainings,1))]))
      RETURNING id INTO cid;
    INSERT INTO emails (contact_id, address, is_primary)
      VALUES (cid, lower(regexp_replace(firsts[1+(i%array_length(firsts,1))]||'.'||lasts[1+((i*17+i/7)%array_length(lasts,1))],'[^a-z.]','','gi'))||i||'@chonkmail.example', true);
    INSERT INTO phones (contact_id, number_e164, is_primary)
      VALUES (cid, '+1206'||lpad((5550000 + i)::text,7,'0'), true);
    IF i % 2 = 0 THEN
      INSERT INTO addresses (contact_id, line1, city, region, postal_code, is_primary)
        VALUES (cid, (100+(i*7)%8900)::text||' '||streets[1+(i%12)]||' St', cities[1+(i%15)], 'WA', (98000+(i%900))::text, true);
    END IF;

    -- treat donations: ~3/4 of cats, spread across their whole tenure with a mild
    -- upward trend, occasional major chonk gift.
    IF i % 4 <> 0 THEN
      ndon := 5 + (i % 10);
      FOR j IN 1..ndon LOOP
        frac := j::double precision / (ndon + 1);
        gdate := created + tenure * frac;
        IF i % 25 = 0 AND j = ndon THEN
          base := (array[100000,150000,250000,500000])[1+((i+j) % 4)];
        ELSE
          base := (array[2500,5000,10000,2500,5000,7500,15000,10000,20000,5000])[1+((i*3+j) % 10)];
        END IF;
        amt := round(base * (1 + frac * 0.6))::int;
        INSERT INTO orders (contact_id, status, currency, total_cents, source, campaign_id, created_at)
          VALUES (cid,'completed','USD',amt,'bulkseed', camp_bag[1+(j % array_length(camp_bag,1))], gdate) RETURNING id INTO oid;
        INSERT INTO order_items (order_id, kind, amount_cents, fund_id, label)
          VALUES (oid,'donation',amt, fund_bag[1+((i+j) % 6)],'Treats & kibble');
        INSERT INTO payments (order_id, contact_id, amount_cents, currency, method, processor, status, net_cents, received_at)
          VALUES (oid,cid,amt,'USD',(array['card','card','card','check','cash'])[1+((i+j)%5)],'mock','completed',amt,gdate)
          RETURNING id INTO pid;
        INSERT INTO activities (contact_id, type, subject, occurred_at)
          VALUES (cid,'donation','Treats gift: $'||(amt/100)::text,gdate);
        IF amt >= 100000 AND i > 4 THEN
          INSERT INTO soft_credits (payment_id, contact_id, amount_cents)
            SELECT pid, id, amt FROM contacts WHERE source='bulkseed' AND id <> cid ORDER BY display_name LIMIT 1;
        END IF;
      END LOOP;
    END IF;

    -- memberships: ~2/3 of cats; annual terms renewed year over year, ~1/5 lapse.
    IF i % 3 <> 0 THEN
      yrs := greatest(0, floor(extract(epoch from tenure) / (365*86400))::int);
      FOR t IN 0..yrs LOOP
        EXIT WHEN t > 0 AND (i % 5 = 0) AND t >= (1 + (i % greatest(1,yrs)));
        term_start := (created + (t || ' years')::interval)::date;
        EXIT WHEN term_start > current_date;
        INSERT INTO memberships (contact_id, type_id, join_date, start_date, end_date, auto_renew, source)
          VALUES (cid, mt_bag[1+(i % 10)], created::date, term_start, (term_start + interval '1 year')::date, (i%3=0),'bulkseed')
          RETURNING id INTO mid;
      END LOOP;
    END IF;

    -- event registrations for ~3/4 (1-2 historical events within their tenure)
    IF i % 4 <> 0 THEN
      INSERT INTO registrations (event_id, contact_id, status, role, source, checked_in_at)
        VALUES (evs[1+(i % array_length(evs,1))], cid,
                (array['registered','attended','attended','waitlisted'])[1+(i%4)],
                (array['participant','participant','volunteer'])[1+(i%3)],'bulkseed',
                CASE WHEN i%3=0 THEN created + tenure * 0.8 END);
      IF i % 2 = 0 THEN
        INSERT INTO registrations (event_id, contact_id, status, role, source)
          VALUES (evs[1+((i*7) % array_length(evs,1))], cid, 'attended','participant','bulkseed');
      END IF;
    END IF;

    -- volunteer cats (~1/3): profile, shift signup, cuddle hours across tenure
    IF i % 3 = 0 THEN
      INSERT INTO volunteer_profiles (contact_id) VALUES (cid) ON CONFLICT DO NOTHING;
      INSERT INTO volunteer_signups (shift_id, contact_id, checked_in_at)
        VALUES (vshifts[1+(i % array_length(vshifts,1))], cid,
                CASE WHEN i%2=0 THEN now() - ((15 + i%20)||' days')::interval END);
      yrs := greatest(1, floor(extract(epoch from tenure) / (365*86400))::int);
      FOR k IN 0..(yrs*2) LOOP
        INSERT INTO hours_log (contact_id, hours, source, activity_date, note)
          VALUES (cid, 3+((i+k)%6), 'event',
                  (created + tenure * (k::double precision/(yrs*2+1)))::date, 'Cuddle & care shift');
      END LOOP;
    END IF;

    -- recurring sustainers (~1/6): active monthly/annual treat plans (mock)
    IF i % 6 = 0 THEN
      INSERT INTO recurring_plans (contact_id, amount_cents, currency, frequency, interval_count, processor, status, next_run_at, processor_subscription_id)
        VALUES (cid, (array[1000,1500,2000,2500,5000])[1+(i%5)], 'USD',
                (array['month','month','month','year'])[1+(i%4)], 1, 'mock', 'active',
                now()+((5 + i%25)||' days')::interval, 'sub_bulk_'||i);
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- cat businesses / foundations with sponsorship gifts across years
  -- ---------------------------------------------------------------------------
  FOR i IN 1..array_length(orgs,1) LOOP
    created := now() - ((i*110) % SPAN_DAYS || ' days')::interval;
    INSERT INTO contacts (kind, org_name, display_name, lifecycle_stage, source, primary_chapter_id, created_at)
      VALUES ('organization', orgs[i], orgs[i], (array['donor','prospect','member'])[1+(i%3)], 'bulkseed',
              chap_bag[1+(i % array_length(chap_bag,1))], created)
      RETURNING id INTO cid;
    INSERT INTO emails (contact_id, address, is_primary)
      VALUES (cid, 'giving'||i||'@'||regexp_replace(lower(orgs[i]),'[^a-z]','','g')||'.chonkmail.example', true);
    IF i % 2 = 0 THEN
      FOR t IN 0..3 LOOP
        amt := (array[250000,500000,100000,1000000])[1+((i+t)%4)];
        gdate := now() - ((t*365 + (i*20)%300)||' days')::interval;
        INSERT INTO orders (contact_id, status, currency, total_cents, source, campaign_id, created_at)
          VALUES (cid,'completed','USD',amt,'bulkseed',camp_bag[1+(t % array_length(camp_bag,1))],gdate) RETURNING id INTO oid;
        INSERT INTO order_items (order_id, kind, amount_cents, fund_id, label) VALUES (oid,'donation',amt,fund_adopt,'Corporate treat sponsorship');
        INSERT INTO payments (order_id, contact_id, amount_cents, currency, method, processor, status, net_cents, received_at)
          VALUES (oid,cid,amt,'USD','check','mock','completed',amt,gdate);
      END LOOP;
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- grants pipeline (cat foundations, spread across the window)
  -- ---------------------------------------------------------------------------
  INSERT INTO grants (name, grantor, program, status, amount_requested_cents, amount_awarded_cents, fund_id, submitted_date, decision_date, report_due_date, legacy_table)
  SELECT
    (array['Catnip Garden Grant','Kitten Nursery Fund','Senior Cat Care','Adoption Outreach','Vet Voucher Program','Cat Café Buildout','Foster Network','Litter Supply Drive'])[1+(g%8)]||' '||(extract(year from now())::int - (g/8)),
    (array['Friskies Family Foundation','Temptations Trust','Chewy Community Fund','Meow Mix Giving','The Fancy Feast Foundation','Whiskas Charitable Trust','Purina Paws Fund','Litter Robot Foundation'])[1+(g%8)],
    (array['Adoption Program','Vet Care Fund','Catnip Fund','Cardboard Box Fund'])[1+(g%4)],
    (array['awarded','awarded','reporting','applied','declined','prospect','closed'])[1+(g%7)],
    (array[5000000,3000000,7500000,4000000,1200000,9000000,800000,1800000])[1+(g%8)],
    CASE WHEN g%7 IN (0,1,2,6) THEN (array[4500000,2500000,0,0,0,8000000,800000,0])[1+(g%8)] ELSE 0 END,
    fund_bag[1+(g%6)],
    (current_date - ((g%12)*30 + 40))::date,
    CASE WHEN g%7 <> 3 THEN (current_date - ((g%12)*30 + 10))::date END,
    CASE WHEN g%7 IN (0,2) THEN (current_date + (30 + g%60))::date END,
    'bulkseed'
  FROM generate_series(0,39) g;

  -- ---------------------------------------------------------------------------
  -- pledges (multi-installment treat pledges) for ~60 cats
  -- ---------------------------------------------------------------------------
  INSERT INTO pledges (contact_id, amount_cents, installments, frequency, start_date, fund_id, notes, status, legacy_table)
  SELECT id, (array[120000,240000,60000,600000])[1+(rn::int%4)], 12, 'month',
         (current_date - ((rn::int%24)||' months')::interval)::date, fund_treats, 'Monthly treat pledge', 'active', 'bulkseed'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='bulkseed' AND kind='person' ORDER BY display_name LIMIT 60) c;
  INSERT INTO pledge_installments (pledge_id, seq, due_date, amount_cents, status, paid_date)
  SELECT p.id, gs, (p.start_date + (gs-1) * interval '1 month')::date, p.amount_cents/12,
         CASE WHEN (p.start_date + (gs-1)*interval '1 month')::date <= current_date THEN 'paid' ELSE 'pending' END,
         CASE WHEN (p.start_date + (gs-1)*interval '1 month')::date <= current_date THEN (p.start_date + (gs-1)*interval '1 month')::date END
  FROM pledges p CROSS JOIN generate_series(1,12) gs WHERE p.legacy_table='bulkseed';

  -- ---------------------------------------------------------------------------
  -- moves-management pipeline (~50 major-chonk opportunities)
  -- ---------------------------------------------------------------------------
  INSERT INTO opportunities (contact_id, owner_id, title, stage, status, amount_cents, probability,
                             expected_close, fund_id, next_action, next_action_date, closed_at, notes)
  SELECT c.id, admin_uid,
    (array['Major treat-gift ask','Catnip endowment lead','Planned nap-gift conversation','Board matching treats','Corporate sponsorship'])[1+(rn::int % 5)],
    (array['identification','qualification','cultivation','solicitation','stewardship'])[1+(rn::int % 5)],
    CASE WHEN rn::int % 9 = 0 THEN 'won' WHEN rn::int % 13 = 0 THEN 'lost' ELSE 'open' END,
    (array[500000,1000000,2500000,250000,5000000])[1+(rn::int % 5)],
    (array[10,25,50,75,90])[1+(rn::int % 5)],
    current_date + (rn::int % 90), fund_adopt,
    'Schedule a follow-up headbonk', current_date + (rn::int % 14),
    CASE WHEN rn::int % 9 = 0 THEN now() - (rn::int % 60 || ' days')::interval END,
    'Cultivating toward a year-end chonk ask.'
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='bulkseed' ORDER BY display_name LIMIT 50) c;

  -- ---------------------------------------------------------------------------
  -- comms: email sends + open/click events (analytics) for a recent batch
  -- ---------------------------------------------------------------------------
  INSERT INTO email_sends (contact_id, template_id, to_email, subject, status, opened_at, clicked_at, created_at)
  SELECT c.id, t.id, e.address, t.subject, 'sent',
    CASE WHEN c.rn % 3 <> 0 THEN now() - ((c.rn % 48)::text||' hours')::interval END,
    CASE WHEN c.rn % 4 = 0 THEN now() - ((c.rn % 24)::text||' hours')::interval END,
    now() - ((c.rn % 30)::text||' days')::interval
  FROM (SELECT id, row_number() OVER () rn FROM contacts WHERE source='bulkseed' AND kind='person' ORDER BY created_at DESC LIMIT 1200) c
  JOIN LATERAL (SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1) e ON true
  CROSS JOIN (SELECT id, subject FROM message_templates WHERE name IN ('Chonk: Newsletter','Chonk: Treat Appeal')) t;

  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT id, 'open', NULL, opened_at FROM email_sends WHERE opened_at IS NOT NULL AND to_email LIKE '%@chonkmail.example';
  INSERT INTO email_events (email_send_id, type, url, at)
  SELECT es.id, 'click',
    (array['https://chonk.example/events','https://chonk.example/donate','https://chonk.example/volunteer'])[1+((row_number() OVER ())::int % 3)],
    es.clicked_at
  FROM email_sends es WHERE es.clicked_at IS NOT NULL AND es.to_email LIKE '%@chonkmail.example';

  -- ---------------------------------------------------------------------------
  -- a published satisfaction survey with responses
  -- ---------------------------------------------------------------------------
  INSERT INTO surveys (slug, title, description, kind, status, fields, settings, published_at) VALUES
  ('bulk-cat-survey','Cat Satisfaction Survey','Help us keep the naps premium and the treats flowing.','survey','published',
   '[{"id":"q1","type":"radio","props":{"label":"How many naps per day is ideal?","options":["3-4 (amateur)","5-7 (respectable)","8-12 (professional)","Why stop napping"]}},
     {"id":"q3","type":"text","props":{"label":"What is your favorite cardboard box?"}}]'::jsonb,
   '{"thank_you":"Thanks! Here is a treat 🐟"}'::jsonb, now()-interval '30 days');

  INSERT INTO survey_responses (survey_id, contact_id, display_name, email, answers, comment, submitted_at)
  SELECT sv.id, c.id, c.display_name,
    COALESCE((SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),''),
    jsonb_build_object('q1',(array['3-4 (amateur)','5-7 (respectable)','8-12 (professional)','Why stop napping'])[1+(c.rn::int%4)],'q3','The medium Amazon one'),
    '', now()-((c.rn::int%60)::text||' days')::interval
  FROM (SELECT id, display_name, row_number() OVER () rn FROM contacts WHERE source='bulkseed' AND kind='person' ORDER BY display_name LIMIT 200) c
  CROSS JOIN (SELECT id FROM surveys WHERE slug='bulk-cat-survey') sv;

  -- pre-register ~60 members across the 6 upcoming events (~10 each) so rosters +
  -- "X registered" counts aren't empty.
  INSERT INTO registrations (event_id, contact_id, status, role, source)
  SELECT ue.id, c.id, 'registered', 'attendee', 'bulkseed'
  FROM (SELECT id, row_number() OVER (ORDER BY start_at) rn FROM events WHERE slug LIKE 'bulk-up-%') ue
  JOIN (SELECT id, row_number() OVER (ORDER BY display_name) rn FROM contacts WHERE source='bulkseed' AND kind='person' LIMIT 60) c
    ON ((c.rn - 1) % 6) + 1 = ue.rn;

  -- Camp registrations with full answers (shows the admin roster + responses view).
  INSERT INTO registrations (event_id, contact_id, status, role, source, answers)
  SELECT e.id, c.id, 'registered', 'attendee', 'bulkseed',
    jsonb_build_object(
      'kcname', c.first_name||' Jr', 'kcage', (6 + (c.rn::int % 18))::text,
      'kcemerg', 'Mama '||c.last_name||' · 555-0'||lpad((100+c.rn::int)::text,3,'0'),
      'kcshirt', (array['XS','S','M','L'])[1+(c.rn::int % 4)], 'kcwaiver', 'accepted')
  FROM (SELECT id FROM events WHERE slug='bulk-up-camp') e
  CROSS JOIN (SELECT id, first_name, last_name, row_number() OVER (ORDER BY display_name) rn
              FROM contacts WHERE source='bulkseed' AND kind='person' LIMIT 8) c;

  RAISE NOTICE 'Bulk CHONK cat seed complete: % cats + % cat orgs across 11 clowders, 12 years of treats/memberships/adoption fairs/cuddle hours, grants, pledges, pipeline, comms, survey. Maximum chonk. 🐈', N, array_length(orgs,1);
END $$;

-- ---------------------------------------------------------------------------
-- Event tags (demo) — generic, filterable categories powering the public Events
-- + Calendar tag filters and the admin event tagger. Uses the generic tags model
-- (used_for='event', taggables.entity_type='event'). Idempotent: upserts the tags
-- and re-attaches links (demo events get fresh ids on each reseed).
-- ---------------------------------------------------------------------------
INSERT INTO tags (name, label, color, used_for) VALUES
  ('evt-family','Family-friendly','#0ea5e9','event'),
  ('evt-youth','Youth','#7c3aed','event'),
  ('evt-free','Free','#16a34a','event'),
  ('evt-fundraiser','Fundraiser','#db2777','event')
ON CONFLICT (name) DO UPDATE SET label=EXCLUDED.label, color=EXCLUDED.color, used_for='event', is_active=true;

DELETE FROM taggables WHERE entity_type='event'
  AND tag_id IN (SELECT id FROM tags WHERE name IN ('evt-family','evt-youth','evt-free','evt-fundraiser'));

WITH ev AS (SELECT id, event_type FROM events WHERE is_public AND status='active')
INSERT INTO taggables (tag_id, entity_type, entity_id)
SELECT t.id, 'event', ev.id
FROM ev JOIN tags t ON t.used_for='event' AND (
       (t.name='evt-fundraiser' AND ev.event_type='fundraiser')
    OR (t.name='evt-youth'      AND ev.event_type='class')
    OR (t.name='evt-family'     AND ev.event_type IN ('class','social','event'))
    OR (t.name='evt-free'       AND NOT EXISTS (SELECT 1 FROM event_prices p WHERE p.event_id=ev.id AND p.is_active))
)
ON CONFLICT DO NOTHING;

SELECT 'cats'          AS entity, count(*) FROM contacts      WHERE source='bulkseed'
UNION ALL SELECT 'orders',        count(*) FROM orders        WHERE source='bulkseed'
UNION ALL SELECT 'memberships',   count(*) FROM memberships   WHERE source='bulkseed'
UNION ALL SELECT 'registrations', count(*) FROM registrations WHERE source='bulkseed'
UNION ALL SELECT 'cuddle_hours',  count(*) FROM hours_log     WHERE contact_id IN (SELECT id FROM contacts WHERE source='bulkseed')
UNION ALL SELECT 'recurring',     count(*) FROM recurring_plans WHERE processor='mock' AND contact_id IN (SELECT id FROM contacts WHERE source='bulkseed');

SELECT min(created_at)::date AS earliest_gift, max(created_at)::date AS latest_gift,
       round(sum(total_cents)/100.0,2) AS total_raised_dollars
FROM orders WHERE source='bulkseed' AND status='completed';
