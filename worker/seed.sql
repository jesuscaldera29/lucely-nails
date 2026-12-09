-- Datos iniciales para Lucely Nails — Uñas siempre bellas

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('salon_name', 'Lucely Nails'),
  ('salon_slogan', 'Uñas siempre bellas'),
  ('salon_phone', '+57 300 000 0000'),
  ('salon_address', 'Av. Principal #45-12, Local 3'),
  ('salon_instagram', '@lucelynails.studio'),
  ('slot_interval_minutes', '30'),
  ('loyalty_points_per_visit', '10'),
  ('loyalty_reward_threshold', '50'),
  ('loyalty_reward_description', 'Manicura Gel Clásica o Diseño Nail Art de Cortesía');

INSERT INTO services (name, category, description, duration_minutes, price, image_url, is_featured, sort_order) VALUES
  ('Manicura Gel Semipermanente', 'Manicura', 'Limpieza profunda de cutícula, limado anatómico, base niveladora y esmaltado en gel de larga duración con brillo espejo.', 60, 45.00, '/images/service-gel.jpg', 1, 1),
  ('Soft Gel & Press-On Luxury', 'Acrílicas & Gel', 'Extensiones ligeras y naturales en soft gel con acabado ultra fino, resistentes hasta por 4 semanas.', 90, 75.00, '/images/service-acrylic.jpg', 1, 2),
  ('Acrílico Esculpido French', 'Acrílicas & Gel', 'Uñas esculpidas a medida en acrílico premium con técnica French elegante o baby boomer y sellado dorado.', 120, 85.00, '/images/service-acrylic.jpg', 1, 3),
  ('Pedicura Spa Rosas & Oro', 'Pedicura', 'Baño relajante con pétalos de rosa, exfoliación orgánica, hidratación profunda, masaje y esmaltado semipermanente.', 75, 55.00, '/images/service-spa.jpg', 1, 4),
  ('Manicura Rusa Combinada', 'Manicura', 'Técnica de precisión con torno para cutícula impecable, nivelación con rubber base y color uniforme.', 75, 58.00, '/images/service-gel.jpg', 0, 5),
  ('Nail Art Editorial (por set)', 'Nail Art', 'Diseños personalizados a mano alzada, pan de oro, efecto perla, micro-francesa o pedrería fina.', 45, 30.00, '/images/hero-nails.jpg', 0, 6),
  ('Retiro Seguro + Tratamiento', 'Spa & Cuidado', 'Retiro delicado sin dañar la lámina ungueal, baño de keratina y aceite nutritivo de almendras.', 40, 25.00, '/images/service-spa.jpg', 0, 7);

INSERT INTO specialists (name, role, bio, specialties, work_days, start_hour, end_hour) VALUES
  ('Lucely', 'Fundadora & Master Nail Artist', 'Especialista en manicura rusa, nivelación con rubber base y diseños minimalistas con pan de oro.', '["Manicura Rusa","Nail Art","Soft Gel"]', '[1,2,3,4,5,6]', '09:00', '19:00'),
  ('Sofía', 'Especialista en Acrílico & Esculpido', 'Experta en estructuras esculpidas, baby boomer y técnicas de larga duración.', '["Acrílico Esculpido","French","Soft Gel"]', '[1,2,3,4,5,6]', '09:30', '18:30'),
  ('Valentina', 'Especialista en Spa & Pedicura', 'Dedicada al cuidado integral de manos y pies con rituales de hidratación y esmaltado gel.', '["Pedicura Spa","Manicura Gel","Spa & Cuidado"]', '[2,3,4,5,6]', '10:00', '19:00');

INSERT INTO gallery_items (title, category, image_url) VALUES
  ('Nude Almendra & Hoja de Oro', 'Nail Art', '/images/hero-nails.jpg'),
  ('Rosa Empolvado Satinado', 'Manicura', '/images/service-gel.jpg'),
  ('French Esculpido Perla', 'Acrílicas & Gel', '/images/service-acrylic.jpg'),
  ('Ritual Spa Rosas & Aceites', 'Pedicura', '/images/service-spa.jpg');
