-- Made-up places in central Madrid, generated deterministically (setseed), so every
-- database built from this file has the same 900 places. Names and addresses are invented.

select setseed(0.2026);

with hubs(name, lat, lng, spread, weight) as (values
  ('Sol', 40.4168, -3.7038, 0.0040, 3), ('Malasaña', 40.4262, -3.7046, 0.0035, 3), ('Lavapiés', 40.4087, -3.7010, 0.0035, 2),
  ('Chamberí', 40.4343, -3.7037, 0.0050, 2), ('Salamanca', 40.4290, -3.6797, 0.0055, 2), ('Arganzuela', 40.3990, -3.6955, 0.0060, 1),
  ('Chamartín', 40.4585, -3.6770, 0.0070, 1), ('Moncloa', 40.4353, -3.7192, 0.0060, 1), ('Retiro', 40.4080, -3.6760, 0.0040, 1)
),
weighted as (select row_number() over (order by h.name, g) k, h.name, h.lat, h.lng, h.spread from hubs h, generate_series(1, h.weight) g),
cats(category, share) as (values
  ('cafe'::place_category, 0.32), ('grocery', 0.18), ('pharmacy', 0.12), ('bike_dock', 0.12), ('ev_charger', 0.10), ('clinic', 0.08), ('library', 0.08)
),
cum as (select category, sum(share) over (order by share desc, category) hi from cats),
n as (select i, random() r_cat, random() r_hub, random() u1, random() u2, random() r_name, random() r_name2, random() r_street, random() r_num, random() r_acc, random() r_hours
      from generate_series(1, 900) i),
picked as (
  select n.*, (select category from cum where n.r_cat <= cum.hi order by hi limit 1) category,
         w.name hub_name, w.lat hub_lat, w.lng hub_lng, w.spread hub_spread
  from n join weighted w on w.k = 1 + floor(n.r_hub * (select count(*) from weighted))::int
)
insert into public.places (name, category, address, geog, hours, accessible)
select
  case p.category
    when 'cafe' then (array['Café','Café','Bar','Tostadero'])[1 + floor(p.r_name2 * 4)::int] || ' ' || (array['Lumen','Olmo','Brasa','Atlas','Cierzo','Mirlo','Ámbar','Nogal','Faro','Carmín','Tilo','Sauce','Prisma','Aldaba','Rocío','Lince'])[1 + floor(p.r_name * 16)::int]
    when 'grocery' then (array['Mercado','Ultramarinos','Despensa','Colmado'])[1 + floor(p.r_name2 * 4)::int] || ' ' || (array['del Barrio','Verde','La Plaza','San Telmo','Norte','Central','La Esquina','El Patio'])[1 + floor(p.r_name * 8)::int]
    when 'pharmacy' then 'Farmacia ' || (array['Alameda','Robledo','Cedro','Arcos','Puerta','Fuentes','Vega','Prado','Laurel','Mirador','Ortega','Serrano','Molina','Navarro','Herrera','Castaño','Ibarra','Montero','Lozano','Peñalver','Quintana','Salcedo','Toledo','Urrutia','Valero','Zamora','Benítez','Carrasco','Duarte','Esteban'])[1 + (p.i * 7 + p.i / 30) % 30]
    when 'clinic' then (array['Centro de Salud','Clínica','Consultorio'])[1 + floor(p.r_name2 * 3)::int] || ' ' || (array['Las Flores','Norte','Arcángel','Del Parque','Santa Ana','La Ribera','Alameda','Los Robles','El Mirador','La Vega','El Encinar','La Fuente'])[1 + (p.i * 5) % 12]
    when 'library' then 'Biblioteca ' || (array['Las Letras','Del Puente','Aurora','Los Olivos','Del Mirador','Las Acacias','El Faro','La Glorieta','Los Robles','El Mirlo','La Pradera','Los Tilos','El Encinar','La Fuente','Los Pinos','El Olmo','La Colina','Las Huertas'])[1 + (p.i * 5) % 18]
    when 'ev_charger' then 'Charging point ' || (array['A','B','C','D','E','F'])[1 + floor(p.r_name * 6)::int] || lpad(((p.i * 7) % 97)::text, 2, '0')
    else 'Bike dock ' || lpad(((p.i * 13) % 211)::text, 3, '0')
  end,
  p.category,
  'Calle de ' || (array['Los Almendros','La Brújula','El Telar','Los Tilos','La Cometa','El Cántaro','La Veleta','Los Arcos','El Ancla','La Linterna','Los Sauces','El Mirlo','La Rueda','Las Campanas'])[1 + floor(p.r_street * 14)::int]
    || ' ' || (1 + floor(p.r_num * 120)::int)::text || ', ' || p.hub_name,
  st_setsrid(st_makepoint(
    p.hub_lng + p.hub_spread * 1.3 * sqrt(-2 * ln(greatest(p.u1, 1e-9))) * sin(2 * pi() * p.u2),
    p.hub_lat + p.hub_spread * sqrt(-2 * ln(greatest(p.u1, 1e-9))) * cos(2 * pi() * p.u2)
  ), 4326)::geography,
  case
    when p.category in ('ev_charger', 'bike_dock') then '{"mon":[["00:00","24:00"]],"tue":[["00:00","24:00"]],"wed":[["00:00","24:00"]],"thu":[["00:00","24:00"]],"fri":[["00:00","24:00"]],"sat":[["00:00","24:00"]],"sun":[["00:00","24:00"]]}'::jsonb
    when p.category = 'pharmacy' and p.r_hours < 0.2 then '{"mon":[["00:00","24:00"]],"tue":[["00:00","24:00"]],"wed":[["00:00","24:00"]],"thu":[["00:00","24:00"]],"fri":[["00:00","24:00"]],"sat":[["00:00","24:00"]],"sun":[["00:00","24:00"]]}'
    when p.category = 'pharmacy' then '{"mon":[["09:30","14:00"],["17:00","21:00"]],"tue":[["09:30","14:00"],["17:00","21:00"]],"wed":[["09:30","14:00"],["17:00","21:00"]],"thu":[["09:30","14:00"],["17:00","21:00"]],"fri":[["09:30","14:00"],["17:00","21:00"]],"sat":[["10:00","14:00"]]}'
    when p.category = 'cafe' then '{"mon":[["08:00","20:00"]],"tue":[["08:00","20:00"]],"wed":[["08:00","20:00"]],"thu":[["08:00","20:00"]],"fri":[["08:00","22:00"]],"sat":[["09:00","22:00"]],"sun":[["09:00","15:00"]]}'
    when p.category = 'grocery' then '{"mon":[["09:00","21:30"]],"tue":[["09:00","21:30"]],"wed":[["09:00","21:30"]],"thu":[["09:00","21:30"]],"fri":[["09:00","21:30"]],"sat":[["09:00","21:30"]],"sun":[["10:00","15:00"]]}'
    when p.category = 'clinic' then '{"mon":[["08:00","15:00"]],"tue":[["08:00","15:00"]],"wed":[["08:00","20:00"]],"thu":[["08:00","15:00"]],"fri":[["08:00","15:00"]]}'
    else '{"mon":[["10:00","20:00"]],"tue":[["10:00","20:00"]],"wed":[["10:00","20:00"]],"thu":[["10:00","20:00"]],"fri":[["10:00","20:00"]],"sat":[["10:00","14:00"]]}'
  end::jsonb,
  p.r_acc < case when p.category in ('clinic', 'library', 'pharmacy') then 0.85 else 0.45 end
from picked p
order by p.i;

analyze public.places;
