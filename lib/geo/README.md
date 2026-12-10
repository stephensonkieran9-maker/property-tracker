# UK places

`uk-places.json` maps postcode districts, place names and street names to a town or city
(every London district → "London"). Used by `lib/portal/lostAreas.ts` for the Offers lost page.
Rebuild with `scripts/build-uk-places.py` (instructions at the top of that file).

Derived from OS Open Names (April 2026) and the ONS Postcode Directory (February 2026),
via the `uk-address-lookup` npm package, under the Open Government Licence v3.0.

Contains OS data © Crown copyright and database right 2026
Contains Royal Mail data © Royal Mail copyright and database right 2026
Source: Office for National Statistics licensed under the Open Government Licence v.3.0
