# Coffee Brewer - Domain Glossary

## Core Entities

### Coffee Bean
- **Definition**: A coffee bean with inventory tracking
- **Attributes**: name, origin, roast date, purchase date, remaining grams, variety, processing method, barcode, pre-ground
- **Business Rules**: 
  - Remaining grams cannot be negative
  - Each bean is one bag; bags of the same coffee share a barcode (EAN/UPC)
  - Roast date must be before purchase date
  - Beans are considered "fresh" within 30 days of roast; without a roast date, freshness is unknown

### Grinder
- **Definition**: Coffee grinding equipment with setting ranges
- **Attributes**: brand, model, grinder type, min setting, max setting, clicks per number, scale type
- **Types**: BurrConical, BurrFlat, Blade, Manual, Electric
- **Business Rules**:
  - Max setting must be greater than min setting
  - Settings must be non-negative

### Brewing Session
- **Definition**: A complete coffee brewing session record
- **Attributes**: bean, grinder, brewing method, grind setting, water temp, brew time, coffee grams, water grams, rating, tasting notes
- **Business Rules**:
  - Water:coffee ratio must fall within the selected brewing method's accepted band
  - Rating must be in 0.5 increments from 1.0-10.0
  - Coffee dose, water weight, temperature, and brew time must fall within the selected method's accepted ranges
  - Grind setting must be within grinder's range
  - Pre-ground coffee is brewed without a grinder or a grind setting; whole beans need both

### Brew in progress
- **Definition**: A brewing session that has been started but whose result is not recorded yet
- **Business Rules**:
  - Starting a brew takes its coffee from the bean; recording the result does not
  - Cancelling or discarding it deletes the session and returns the coffee
  - The result (time, temperature, ratings, notes) can be revised later; the recipe cannot

### Brewing Method
- **Definition**: Technique used to brew coffee
- **Values**: V60, Chemex, French Press, AeroPress, Espresso, Moka, ColdBrew, Other

## Key Concepts

### Coffee Ratio
- **Formula**: `water_grams / coffee_grams`
- **Valid Range**: Depends on the brewing method (e.g. Espresso: 1.5-3.0; V60 and Chemex: 14.0-18.0, expressed as water:coffee)
- **Example**: 20g coffee + 320g water = 16:1 ratio

### Grind Setting Validation
- Each grinder has a valid range (min-max)
- The decimal counts clicks past the number: with three clicks per number the dial goes 4, 4.1, 4.2, 5
- Settings must be on a click within this range
- Validation occurs at both application and database levels

### Inventory Management
- Beans track remaining quantity in grams
- Brewing sessions automatically decrement bean quantity
- Insufficient quantity prevents brewing

### Session Filtering
- Filter by bean
- Filter by when it was brewed
- Filter by bean origin
- Filter by roast date range
- Filter by grinder type
- Filter by minimum rating
- Search across multiple fields

## Technical Terms

### Vertical Stepper
- Unique UI component from original sump-it
- 3-step workflow: Equipment → Parameters → Rate
- Progressive disclosure pattern
- Coffee-themed styling

### Type Safety
- Typed REST communication between frontend and backend
- Database constraints for data integrity

### Validation Layers
1. **Frontend**: Zod schemas in TypeScript
2. **Backend**: Rust validation with custom error types
3. **Database**: PostgreSQL CHECK constraints
4. **Business Logic**: Domain validation in service layer