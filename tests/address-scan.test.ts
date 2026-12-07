// The address scan (tests/address-scan.ts) against ordinary site copy, which must pass, and real addresses, which it must catch.
// Each line is a piece of page HTML, scanned on its own. Copy that trips the scan, or an address that gets past it, becomes a line here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addressesIn, FOOTER, jsonLdFaults, SAMPLE_STREET, shownAddresses, streetOf } from "./address-scan.ts";

const real = (html: string) => addressesIn(html).filter((s) => s !== SAMPLE_STREET);

/** Ordinary workshop copy in English, French and Chinese, in the site's own markup where it has one: none of it is an address. */
const MUST_PASS = [
  // Found by the review of the R248 merge: each of these failed the scan.
  "<p>Choose from 4 Drive modes: Comfort, Sport and Eco.</p>",
  "<p>We replace the 5 Way valve on the Airmatic block.</p>",
  "<p>Every 4 Wheel Drive system gets a transfer case check.</p>",
  "<p>Book a 30 Minute Test Drive after the repair.</p>",
  "<p>The 2 Dr Coupe and the 4 Dr Sedan share the B58.</p>",
  '<p class="review-meta"><span class="vh">5 out of 5</span><time class="mono" datetime="2026-10-14">Oct 14, 2026</time></p><blockquote><p>Way faster than I expected.</p></blockquote>',
  '<p class="post-meta mono"><time datetime="2026-10-28">Oct 28, 2026</time></p><h3><a href="/feinwerk-auto/blog/road-salt/">Road salt and your brakes</a></h3>',
  '<li class="card step"><span class="step-n mono">02</span><h3>Drive in, or drop the keys</h3></li>',
  "<h3>Entrance, step 2</h3><p>Drive in through bay door 2. Four customer spots are marked next to the office door.</p>",
  "<p>Étape 4 Drive-in sans rendez-vous.</p>",
  "<p>Prenez la 1 route Panoramique vers Whistler.</p>",
  "<p>4 Wheel Drive 四驱系统检查</p>",
  "<p>Step 2 Drive in through bay door 2.</p>",
  "<h3>2026 Road Trip Checklist</h3>",
  "<h3>5 Highway Driving Tips for Winter</h3>",
  "<p>Open Mon to Sat 8:00 Drive-in welcome.</p>",
  "<p>2.0 Drive-E engine on the Volvo XC60</p>",
  "<p>The 1 Place in Vancouver for DSG service</p>",
  "<p>Our 2 Lane drive-through bay</p>",
  "<p>Pick up at 5 Court side spots by the office</p>",
  "<p>2 St. Christopher medals left in the lounge</p>",
  "<p>Mercedes 9G-Tronic: 9 Speed Drive with paddles</p>",
  // Colours and tokens shaped like a postal code.
  '<meta name="theme-color" content="#E0E0E0" media="(prefers-color-scheme: light)">',
  '<meta name="theme-color" content="#C0C0C0">',
  '<meta name="theme-color" content="#E5E5E5">',
  '<meta name="theme-color" content="#A1B2C3">',
  '<meta name="google-site-verification" content="K2M4P6-qT9xZ3vB1nL8wR0aYcE">',
  '<meta name="google-site-verification" content="qT9-K2M4P6-xZ3vB1nL8wR0aYc">',
  // Found by the hunt after the review: title-case headings and counts, read as a street's name.
  "<h3>5 Checks Before Your Road Trip</h3>",
  "<h3>3 Ways To Drive Safer In Snow</h3>",
  "<h3>7 Tips For Highway Driving At Night</h3>",
  "<p>We are 2 Blocks From Main St, next to the bakery.</p>",
  "<p>1 Hour Express Lane for oil, wipers and bulbs.</p>",
  "<h3>10 Reasons To Drive A Manual</h3>",
  // Found by the hunt: a year before Broadway.
  "<p>Since 2019 Broadway Subway works have closed the curb lane, so use the lane behind the shop.</p>",
  "<p>Depuis 2019, Broadway est en travaux pour le métro.</p>",
  "<p>在 2019 Broadway 地铁施工期间，请提前出门。</p>",
  // Found by the hunt: a year or a highway exit before a street's name.
  "<p>In 2024, Main Street got new bike lanes; allow a few extra minutes.</p>",
  "<p>En 2024, Main Street a eu de nouvelles pistes cyclables.</p>",
  "<p>By 2026, Commercial Drive will have a bus lane.</p>",
  "<p>Since 2019 Main Street has had a bus lane.</p>",
  "<p>Take Exit 28 Grandview Highway and turn right at the lights.</p>",
  "<p>Prenez la sortie 28 Grandview Highway, puis à droite.</p>",
  "<p>从 1 号公路 Exit 28 Grandview Highway 出口下。</p>",
  "<p>After 2020 Kingsway got a bus lane, parking moved to the side streets.</p>",
  "<p>Après 2020 Kingsway a eu une voie réservée aux bus.</p>",
  "<p>During 2025 Granville Street was closed for a month.</p>",
  // Tried in the hunts after the review, and passed as written.
  "<h2>Why Your 2015 Golf Needs A Timing Belt</h2>",
  "<h3>6 Signs Your Clutch Is On The Way Out</h3>",
  "<h3>4 Mistakes That Wreck A Turbo</h3>",
  "<h3>2 Easy Ways To Save On Gas</h3>",
  "<h3>Top 10 Questions About Brake Fluid</h3>",
  "<h3>12 Months Of Free Roadside Assistance</h3>",
  "<h2>Our 2025 Year In Review</h2>",
  "<h3>The 2026 Porsche 911 Review</h3>",
  "<h3>3 best road trips from Vancouver</h3>",
  "<h3>5 common drive shaft noises</h3>",
  "<p>Free 21 Point Inspection with every oil change.</p>",
  "<p>Ask about our 2 Year Warranty on parts and labour.</p>",
  "<p>Our 3 Bay Shop fits vans up to 2.7 m tall.</p>",
  "<p>We fixed my 2012 Mini Cooper in a day. Way better than the dealer.</p>",
  "<p>BMW 330 M Sport, Audi S4 Avant, VW Golf R 4Motion.</p>",
  "<p>Mercedes C 300 4MATIC Sedan, 2021, 48,000 km.</p>",
  "<p>Porsche 718 Cayman GT4, 911 Turbo S, Taycan 4S Cross Turismo.</p>",
  "<p>We service 3 Series, 5 Series and X5.</p>",
  "<p>4 Parking Spots On The Street out front.</p>",
  "<p>2 Doors down from the Shell station on 4th.</p>",
  "<p>We keep 40 Loaner Bikes for customers who ride home.</p>",
  "<p>Book by 5 p.m. Friday for a Saturday slot.</p>",
  "<p>Mon–Fri 7:30 Drop-off, 5:30 Pick-up</p>",
  "<p>Free pickup within 10 km of the shop.</p>",
  "<p>Rated 4.9 Stars On Google</p>",
  "<p>Over 1,500 Five Star Reviews</p>",
  "<p>Winner of the 2023 Best Auto Shop Award.</p>",
  "<p>Back in 2018, Granville Street was closed for a month.</p>",
  "<p>Garantie de 2 ans, pièces et main-d'œuvre.</p>",
  "<p>Inspection en 21 points offerte avec chaque vidange.</p>",
  "<p>Nous sommes à 2 rues de la station de métro.</p>",
  "<h3>5 conseils avant la route des vacances</h3>",
  "<h3>5 signes que votre embrayage faiblit</h3>",
  "<h3>Les 3 meilleures routes de la Colombie-Britannique</h3>",
  "<p>Ouvert du lundi au vendredi, de 8 h à 18 h.</p>",
  "<p>Plus de 1 200 clients satisfaits depuis 2008.</p>",
  "<p>Plus de 30 ans au service des conducteurs de Vancouver.</p>",
  "<p>Notre atelier de 4 baies accueille les fourgonnettes.</p>",
  "<p>Rendez-vous en 2 minutes, en ligne.</p>",
  "<p>Le 1er avril, les pneus d'hiver ne sont plus obligatoires sur la Sea to Sky.</p>",
  "<p>Nous sommes au coin de la 4e Avenue et de Burrard.</p>",
  "<p>Depuis 2021 Kingsway a une voie réservée aux bus.</p>",
  "<p>BMW Série 3 Touring, Mercedes Classe C 300 4MATIC Berline.</p>",
  "<p>自 2019 年起百老汇街地铁施工，请从后巷进入。</p>",
  "<p>每次换机油免费 21 项检查。</p>",
  "<p>零件和工时提供 2 年质保。</p>",
  "<p>周一至周五 8:00–18:00 营业，周六 9:00–15:00。</p>",
  "<p>宝马 3 系 Touring、奔驰 C 300 4MATIC 轿车都可以做。</p>",
  "<p>2024 年 Main Street 新增自行车道。</p>",
  "<h3>5 个信号说明离合器该换了</h3>",
  "<p>我们在西 4 街和 Burrard 交界处。</p>",
  "<p>4 月 1 日后不再强制冬季轮胎。</p>",
  "<p>Highway 1 和 Highway 99 都很方便。</p>",
  // Passed before the review and must keep passing.
  "<p>24 Hours of Le Mans. 911 Carrera. A4 Avant. N20 B48. 225/45 R17. V8 5W30. M3 4G1.</p>",
  "<p>BMW xDrive and sDrive: we service both.</p>",
  "<p>Front pads and rotors $412. Labour rate $165 an hour (sample).</p>",
  "<p>Monday 8:00 a.m. – 6:00 p.m. Saturday 9:00 a.m. – 3:00 p.m.</p>",
  "<p>Les 24 Heures du Mans. Pneus 225/45 R17, huile 5W30, moteur V8.</p>",
  "<p>勒芒 24 小时耐力赛。适用 A4 Avant 和 911 Carrera。轮胎 225/45 R17。</p>",
];

/** A real address or postal code, alone or beside the sample one: each line must give a match other than the sample. */
const MUST_FAIL = [
  // The faults tests/dist-gaps.test.ts plants into a copy of dist.
  "<footer><p>Visit 2150 W Broadway, Vancouver, BC</p></footer>",
  "<p>Vancouver, BC V6K 2E9</p>",
  "<p>1234, rue Main, Vancouver</p>",
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"AutoRepair","address":{"@type":"PostalAddress","streetAddress":"2150 W Broadway","addressLocality":"Vancouver","postalCode":"V6K 2E9"}}</script>',
  '<abbr title="2150 W Broadway">Shop</abbr>',
  "<p>88 Sample Way, Vancouver, BC V6K 2E9</p>",
  // Address forms a real one would take.
  "<p>1500 West Georgia St</p>",
  "<p>200 Burrard Street, Vancouver</p>",
  "<p>123 Main St.</p>",
  "<p>8500 Granville St</p>",
  "<p>4567 Kingsway, Burnaby</p>",
  "<p>2150 West Broadway</p>",
  "<p>2150 W. Broadway</p>",
  "<p>#5-2150 W Broadway</p>",
  "<p>1055 Canada Place</p>",
  "<p>1800 Marine Drive, North Vancouver</p>",
  "<p>12345 King George Blvd, Surrey</p>",
  "<p>6551 No. 3 Rd, Richmond</p>",
  "<p>1234 Commercial Dr</p>",
  "<p>V6K2E9</p>",
  "<p>V6K-2E9</p>",
  "<p>Vancouver, BC V6K&nbsp;2E9</p>",
  "<p>Vancouver (C.-B.) V6K&#8239;2E9</p>",
  "<p>温哥华，邮编V6K 2E9。</p>",
  "<p>1234 rue Sainte-Catherine Ouest, Montréal</p>",
  "<p>1234, boulevard Saint-Laurent</p>",
  // Found by the review of the R248 merge: each of these got past the scan.
  "<p>Visit 2150 W 4th Ave, Vancouver</p>",
  "<p>1080 W 7th Ave</p>",
  "<p>2150 West 4th Avenue</p>",
  '<script type="application/ld+json">{"@type":"AutoRepair","address":{"@type":"PostalAddress","streetAddress":"2150 W 4th Ave","addressLocality":"Vancouver"}}</script>',
  '<input name="address" placeholder="2150 W Broadway, Vancouver">',
  '<input name="address" value="2150 W Broadway">',
  "<p>3200 East 1st Ave</p>",
  "<p>1234 E 22nd Ave</p>",
  "<p>4400 W 33rd Ave</p>",
  // A street name of three words, which the hunt's fixes must not drop.
  "<p>8888 University High St, Burnaby</p>",
  // Broadway with its direction after it, as Canada Post's French form writes it, and a number shaped like a year.
  "<p>2150, Broadway Ouest, Vancouver</p>",
  "<p>2150 Broadway West</p>",
  "<p>2019 W Broadway</p>",
  // Numbers shaped like a year, after a word that is no year's.
  "<p>Find us at 2050 Main St.</p>",
  "<p>2050, rue Main</p>",
  "<p>我们在 2050 W Broadway。</p>",
  "<p>Drop by 2150 W Broadway after work.</p>",
  "<p>We moved from 2150 W Broadway to the new bay.</p>",
];

/** The sample address, however a page spaces it: the scan finds it, and only it. */
const SAMPLE_FORMS = [
  "<p>88 Sample Way, Vancouver, BC</p>",
  "<dd>88&nbsp;Sample&nbsp;Way, Vancouver, BC</dd>",
  "<p>88 <strong>Sample</strong> Way</p>",
  "<p>88, Sample Way, Vancouver (C.-B.)</p>",
];

test("ordinary copy reads as no address", () => {
  assert.deepEqual(MUST_PASS.map((html) => ({ html, found: real(html) })).filter((r) => r.found.length), []);
});

test("a real address or postal code is caught", () => {
  assert.deepEqual(MUST_FAIL.filter((html) => !real(html).length), []);
});

// Pages that never close what they open. A scan that starts over at each "<" takes minutes on these (an unclosed-tag
// flood of 1 MB took 491 s in the second review); one pass takes milliseconds, so the bound is loose on purpose.
test("a 1 MB page of unclosed tags, quotes, comments or scripts is read in under 2 seconds", () => {
  const MB = 1 << 20;
  const fill = (unit: string) => unit.repeat(Math.ceil(MB / unit.length)).slice(0, MB);
  const floods = {
    tags: fill("<a"),
    scripts: fill("<script "),
    json: fill('<script type="application/json">'),
    quotes: `<p ${fill(' title="x')}`,
    comments: fill("<!--"),
    bogus: fill("<!"),
    "end tags": fill("</ "),
    "less-than signs": `<p>${fill("a < b ")}</p>`,
    entities: `<p>${fill("&#1")}</p>`,
    attributes: fill('<p title="V6K 2E9" '),
    dt: fill("<dt"),
    "address rows": fill("<dt>Address</dt><dd>88 Sample Way"),
    headings: fill('<h2 id="find-title"'),
    "JSON-LD": fill('<script type="application/ld+json">{"streetAddress":"'),
  };
  for (const [name, html] of Object.entries(floods)) {
    const start = performance.now();
    addressesIn(html);
    jsonLdFaults(html);
    shownAddresses(html);
    const ms = performance.now() - start;
    assert.ok(ms < 2000, `${name}: ${Math.round(ms)} ms`);
  }
});

test("the sample address is found as the sample, however it is spaced", () => {
  assert.deepEqual(SAMPLE_FORMS.map((html) => ({ html, found: addressesIn(html) })).filter((r) => r.found.join() !== SAMPLE_STREET), []);
});

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const shop = (address: unknown) => ld({ "@context": "https://schema.org", "@type": "AutoRepair", name: "Feinwerk Auto", address });

/** JSON-LD a crawler reads: only the sample street, and no postal code. */
const JSON_LD_PASS = [
  shop({ "@type": "PostalAddress", streetAddress: "88 Sample Way", addressLocality: "Vancouver", addressRegion: "BC" }),
  shop({ "@type": "PostalAddress", streetAddress: " 88  Sample Way ", addressLocality: "Vancouver" }),
  // site.json's postal code is "", and an empty one names no place.
  shop({ "@type": "PostalAddress", streetAddress: "88 Sample Way", postalCode: "" }),
  ld({ "@type": "WebPage", name: "Brakes" }),
  // Not JSON-LD: the page script's strings. The postal-code scan reads them; this check is for what a crawler takes as an address.
  '<script type="application/json">{"streetAddress":"2150 W Broadway"}</script>',
  // A block that doesn't parse is skipped, as a crawler skips it.
  '<script type="application/ld+json">{"streetAddress":"2150 W Broadway",</script>',
];
const JSON_LD_FAIL = [
  shop({ "@type": "PostalAddress", streetAddress: "13450 104 Ave", addressLocality: "Surrey" }),
  shop({ "@type": "PostalAddress", streetAddress: "#200-1234 Main St", addressLocality: "Vancouver" }),
  shop({ "@type": "PostalAddress", streetAddress: "88 Sample Way", postalCode: "V6K 2E9" }),
  shop({ "@type": "PostalAddress", streetAddress: "88 Sample Way, Unit 5" }),
  shop({ "@type": "PostalAddress", streetAddress: "2150 W BROADWAY" }),
  ld({ "@graph": [{ "@type": "WebPage" }, { "@type": "AutoRepair", address: { streetAddress: "8888 No 3 Rd" } }] }),
  ld([{ "@type": "Place", address: { "@type": "PostalAddress", postalCode: "V5T3E1" } }]),
];

test("JSON-LD names only the sample street and no postal code", () => {
  assert.deepEqual(JSON_LD_PASS.map((html) => ({ html, faults: jsonLdFaults(html) })).filter((r) => r.faults.length), []);
  assert.deepEqual(JSON_LD_FAIL.filter((html) => !jsonLdFaults(html).length), []);
});

/** The site's three address places, in its own markup, holding the sample. */
const SHOWN_PASS = [
  '<dl class="footer-contact"><div><dt>Address</dt><dd>88 Sample Way, Vancouver, BC</dd></div></dl>',
  "<dl><div><dt>Adresse</dt><dd>88&nbsp;Sample&nbsp;Way, Vancouver, BC</dd></div></dl>",
  "<dl><div><dt>地址</dt><dd>88 Sample Way, Vancouver, BC</dd></div></dl>",
  // City and region are no secret: only the street is compared.
  "<dl><div><dt>Address</dt><dd>88 Sample Way, Burnaby, BC</dd></div></dl>",
  '<div class="visit-info"><h3>Address</h3><p>88 Sample Way, Vancouver, BC</p><h3>Hours</h3></div>',
  '<h2 id="find-title">Finding the unit</h2><p>88 Sample Way, Vancouver, BC</p>',
  // Other rows of the footer are not addresses.
  '<dl><div><dt>Phone</dt><dd><a class="phone" href="tel:+16045550148">604-555-0148</a></dd></div></dl>',
];
const SHOWN_FAIL = [
  '<dl class="footer-contact"><div><dt>Address</dt><dd>13450 104 Ave, Surrey, BC</dd></div></dl>',
  "<dl><div><dt>Adresse</dt><dd>1234, rue Main, Vancouver (C.-B.)</dd></div></dl>",
  "<dl><div><dt>地址</dt><dd>2150 W Broadway, Vancouver, BC</dd></div></dl>",
  "<dl><div><dt>Address</dt><dd>Unit 5, 88 Sample Way, Vancouver, BC</dd></div></dl>",
  "<dl><div><dt>Address</dt><dd>2150&nbsp;W&nbsp;Broadway</dd></div></dl>",
  '<div class="visit-info"><h3>Address</h3><p>2329 West Mall, Vancouver, BC</p></div>',
  '<h2 id="find-title">Trouver l’atelier</h2><p>8888 No 3 Rd, Richmond, BC</p>',
];

test("each place the site renders its address holds the sample street", () => {
  const off = (html: string) => shownAddresses(html).filter((s) => streetOf(s.address) !== SAMPLE_STREET);
  assert.deepEqual(SHOWN_PASS.filter((html) => off(html).length), []);
  // A pass line that holds the sample must be found in its place, or the check would pass it unread.
  assert.deepEqual(SHOWN_PASS.filter((html) => html.includes("Sample") && !shownAddresses(html).length), []);
  assert.deepEqual(SHOWN_FAIL.filter((html) => !off(html).length), []);
  assert.deepEqual(shownAddresses(SHOWN_PASS[0]).map((s) => s.where), [FOOTER]);
});
