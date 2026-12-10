import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface PhotoVibeAnalysis {
  environment: string;
  mood: string;
  sceneSummary: string;
  vibeKeywords: string[];
  suggestedCaption: string;
  songQueries: string[];
  engine: 'flash-lite' | 'embedding-2' | 'hydrogen';
}

interface ScenePrototype {
  id: string;
  visualDescription: string;
  environment: string;
  mood: string;
  sceneSummary: string;
  vibeKeywords: string[];
  suggestedCaption: string;
  queriesByLanguage: Record<string, [string, string, string]>;
}

const SCENE_PROTOTYPES: ScenePrototype[] = [
  {
    id: 'sunset-beach',
    visualDescription:
      'Golden hour sunset at the beach, orange pink sky over ocean waves, sandy shore, silhouette by the sea, warm coastal evening glow',
    environment: 'Golden-Hour Beach',
    mood: 'Warm & Romantic',
    sceneSummary:
      'Warm coastal sunset tones and breezy sea horizons call for dreamy acoustic and romantic status anthems.',
    vibeKeywords: ['Sunset', 'Golden Hour', 'Ocean Breeze', 'Romantic'],
    suggestedCaption: 'Salt in the air, sunset in my soul.',
    queriesByLanguage: {
      Auto: ['Kesariya Arijit Singh official', 'Bojhena Shey Bojhena Arijit Singh', 'Golden Hour JVKE official'],
      Hindi: ['Kesariya Arijit Singh official', 'Ilahi Yeh Jawaani Hai Deewani', 'Sooraj Dooba Hain Arijit Singh'],
      Bengali: ['Tomake Chai Arijit Singh', 'Mon Majhi Re Arijit Singh', 'Egiye De Arijit Singh'],
      English: ['Golden Hour JVKE official', 'Sunset Lover Petit Biscuit', 'Watermelon Sugar Harry Styles'],
      Punjabi: ['Softly Karan Aujla official', 'Lover Diljit Dosanjh', 'Excuses AP Dhillon'],
      Tamil: ['Munbe Vaa AR Rahman', 'Kadal Rasa Naan', 'Vaseegara Bombay Jayashri'],
      Telugu: ['Samajavaragamana Sid Sriram', 'Inkem Inkem Sid Sriram', 'Butta Bomma Armaan Malik'],
      Marathi: ['Sairat Zaala Ji Ajay Atul', 'Zingaat Ajay Atul', 'Man Udhan Varyache'],
    },
  },
  {
    id: 'cozy-lounge',
    visualDescription:
      'Warm cozy indoor lounge or living room, soft amber lamp lighting, aesthetic chill interior, sofa cushions, vinyl records, relaxed mellow evening vibe',
    environment: 'Warm Chill Lounge',
    mood: 'Mellow & Cozy',
    sceneSummary:
      'Soft amber lighting and an inviting lounge atmosphere pair effortlessly with smooth acoustic and chill lo-fi tracks.',
    vibeKeywords: ['Cozy Glow', 'Chill Lounge', 'Warm Lights', 'Mellow'],
    suggestedCaption: 'Slow evenings, warm lights, and the right soundtrack.',
    queriesByLanguage: {
      Auto: ['Tum Se Hi Mohit Chauhan', 'Boba Tunnel Anupam Roy', 'Cigarettes After Sex Apocalypse'],
      Hindi: ['Tum Se Hi Mohit Chauhan', 'Shayad Arijit Singh', 'Raabta Arijit Singh'],
      Bengali: ['Boba Tunnel Anupam Roy', 'Amake Amar Moto Thakte Dao', 'Benche Thakar Gaan Anupam Roy'],
      English: ['Apocalypse Cigarettes After Sex', 'Put Your Records On Corinne Bailey Rae', 'Sunday Best Surfaces'],
      Punjabi: ['Tu Hai Kahan AUR official', 'Jhol Maanu Annural Khalid', 'Insane AP Dhillon'],
      Tamil: ['Enna Solla Pogirai AR Rahman', 'New York Nagaram AR Rahman', 'Malare Premam'],
      Telugu: ['Nuvvostanante Nenoddantana', 'Kola Kalle Ilaa', 'Oosupodu Fidaa'],
      Marathi: ['Mala Ved Lagale Timepass', 'Kitida Navyane Tula', 'Kadhi Tu Mumbai Pune Mumbai'],
    },
  },
  {
    id: 'lofi-study',
    visualDescription:
      'Desk workspace with laptop, books, warm desk lamp, headphones, notebook, coffee mug, quiet late-night study or creative focus session',
    environment: 'Late-Night Study Desk',
    mood: 'Calm & Focused',
    sceneSummary:
      'A quiet lamp-lit workspace built for deep focus, soft lo-fi beats, and comforting late-night melodies.',
    vibeKeywords: ['Focus Mode', 'Lo-Fi Desk', 'Warm Lamp', 'Peaceful'],
    suggestedCaption: 'Quiet nights, warm coffee, and steady dreams.',
    queriesByLanguage: {
      Auto: ['Kun Faya Kun AR Rahman', 'Alote Alote Anupam Roy', 'Lofi Girl chill study beats'],
      Hindi: ['Kun Faya Kun AR Rahman', 'Iktara Wake Up Sid', 'Aas Paas Khuda Rahat Fateh Ali Khan'],
      Bengali: ['Benche Thakar Gaan Anupam Roy', 'Aamar Bhitor Bahire', 'Tumi Jaake Bhalobasho'],
      English: ['Snowman Sia official', 'Dandelions Ruth B', 'Lofi hip hop chill beats'],
      Punjabi: ['Husn Anuv Jain official', 'Baarishein Anuv Jain', 'Alag Aasmaan Anuv Jain'],
      Tamil: ['Pachai Nirame AR Rahman', 'Nenjukkul Peidhidum', 'Vinnaithaandi Varuvaayaa Hosanna'],
      Telugu: ['Undiporaadhey Hushaaru', 'Vachindamma Sid Sriram', 'Priyathama Priyathama'],
      Marathi: ['Deva Tujhya Gabharyala', 'Sukh Kalale Ved', 'Man Mandira'],
    },
  },
  {
    id: 'party-night',
    visualDescription:
      'Vibrant nightclub party crowd, neon purple blue laser lights, DJ booth, dancing people, energetic nightlife concert celebration',
    environment: 'Neon Party Night',
    mood: 'Electric & Hype',
    sceneSummary:
      'Pulsing club lighting and high-voltage nightlife energy demand dancefloor bangers and bass-heavy party anthems.',
    vibeKeywords: ['Club Lights', 'Party Vibe', 'Nightlife', 'High Energy'],
    suggestedCaption: 'Turn the volume up — tonight belongs to the music.',
    queriesByLanguage: {
      Auto: ['Kala Chashma Badshah', 'Badtameez Dil Benny Dayal', 'Blinding Lights The Weeknd'],
      Hindi: ['Kala Chashma Badshah', 'Badtameez Dil Benny Dayal', 'Kar Gayi Chull Badshah'],
      Bengali: ['Ure Jachhe Mon Jeet Gannguli', 'Party All Night Bengali Remix', 'Chumki Choleche remix'],
      English: ['Blinding Lights The Weeknd', 'Levitating Dua Lipa', 'One Dance Drake'],
      Punjabi: ['Brown Munde AP Dhillon', 'Tauba Tauba Karan Aujla', 'Proper Patola Diljit Dosanjh'],
      Tamil: ['Vaathi Coming Anirudh', 'Arabic Kuthu Anirudh', 'Naa Ready Leo'],
      Telugu: ['Naatu Naatu RRR', 'Oo Antava Pushpa', 'Kurchi Madathapetti'],
      Marathi: ['Zingaat Sairat', 'Apsara Aali Ajay Atul', 'Chandra Ajay Atul'],
    },
  },
  {
    id: 'gym-workout',
    visualDescription:
      'Gym fitness workout, dumbbells, barbell, athletic training, running sweat, intense dark dramatic gym lighting, strength motivation',
    environment: 'High-Intensity Gym',
    mood: 'Fierce & Driven',
    sceneSummary:
      'Raw athletic focus and iron-pumping momentum pair best with adrenaline-charged workout and hip-hop anthems.',
    vibeKeywords: ['Beast Mode', 'Workout', 'Adrenaline', 'Unstoppable'],
    suggestedCaption: 'No excuses. Just sweat, rhythm, and grit.',
    queriesByLanguage: {
      Auto: ['Zinda Bhaag Milkha Bhaag', '295 Sidhu Moose Wala', 'Till I Collapse Eminem'],
      Hindi: ['Zinda Bhaag Milkha Bhaag', 'Kar Har Maidaan Fateh', 'Sultan Title Track'],
      Bengali: ['Amra Korbo Joy rock', 'Ekla Cholo Re Amitabh', 'Juddho Fossils Rupam Islam'],
      English: ['Till I Collapse Eminem', 'Believer Imagine Dragons', 'Stronger Kanye West'],
      Punjabi: ['295 Sidhu Moose Wala', 'The Last Ride Sidhu Moose Wala', 'G.O.A.T Diljit Dosanjh'],
      Tamil: ['Vikram Title Track Anirudh', 'Hukum Jailer Anirudh', 'Surviva Anirudh'],
      Telugu: ['Bheemla Nayak Title Song', 'Dosti RRR', 'Srivalli Pushpa'],
      Marathi: ['Morya Morya Ajay Atul', 'Shivba Raja', 'Mauli Mauli Lai Bhaari'],
    },
  },
  {
    id: 'rainy-window',
    visualDescription:
      'Raindrops on glass window, cloudy monsoon sky, wet city street reflections, umbrella in the rain, moody blue grey atmospheric weather',
    environment: 'Monsoon Rainy Window',
    mood: 'Nostalgic & Soulful',
    sceneSummary:
      'Raindrops tracing the glass and misty monsoon skies call for timeless rainy-day ballads and soulful melodies.',
    vibeKeywords: ['Monsoon', 'Raindrops', 'Nostalgic', 'Soulful'],
    suggestedCaption: 'Rain outside, old memories playing on repeat.',
    queriesByLanguage: {
      Auto: ['Baarishein Anuv Jain', 'Brishti Pore Tapur Tupur Bangla', 'Sweater Weather The Neighbourhood'],
      Hindi: ['Baarishein Anuv Jain', 'Tip Tip Barsa Paani', 'Kabira Yeh Jawaani Hai Deewani'],
      Bengali: ['Barsha Ritu Rabindra Sangeet', 'Aaj Ei Dintake Kishore Kumar', 'Tumi Robe Nirobe'],
      English: ['Sweater Weather The Neighbourhood', 'Someone Like You Adele', 'Fix You Coldplay'],
      Punjabi: ['Qismat Ammy Virk', 'Sohneya Guri', 'Pachtaoge Arijit Singh'],
      Tamil: ['Mazhai Kuruvi AR Rahman', 'Vennilave Vennilave', 'Po Nee Po Anirudh'],
      Telugu: ['Nuvvunte Naa Jathaga', 'Pilla Raa RX 100', 'Maguva Maguva Sid Sriram'],
      Marathi: ['Pavsatlya Dhara', 'Yad Lagla Sairat', 'Sar Sukhachi Shravani'],
    },
  },
  {
    id: 'night-city',
    visualDescription:
      'City skyline at night, illuminated skyscrapers, glowing neon streetlights, car light trails on urban avenue, midnight metropolitan vibe',
    environment: 'Midnight City Lights',
    mood: 'Moody & Cinematic',
    sceneSummary:
      'Glowing skyscrapers and late-night urban reflections set the stage for sleek synth-pop and midnight drive tracks.',
    vibeKeywords: ['City Lights', 'Midnight', 'Neon Streets', 'Cinematic'],
    suggestedCaption: 'Lost in the city lights, found in the music.',
    queriesByLanguage: {
      Auto: ['Starboy The Weeknd', 'Tu Hai Kahan AUR', 'Shayad Arijit Singh'],
      Hindi: ['Phir Le Aya Dil Arijit Singh', 'Aaj Din Chadheya Rahat Fateh Ali Khan', 'Channa Mereya Arijit Singh'],
      Bengali: ['Kolkata Anupam Roy', 'Boba Tunnel Anupam Roy', 'Ghumonto Shohore'],
      English: ['Starboy The Weeknd', 'Nightcall Kavinsky', 'Midnight City M83'],
      Punjabi: ['Excuses AP Dhillon', 'With You AP Dhillon', 'Cheques Shubh'],
      Tamil: ['Why This Kolaveri Di', 'Kanave Kanave Anirudh', 'Thalli Pogathey AR Rahman'],
      Telugu: ['Inkem Inkem Kaavaale', 'Nee Kannu Neeli Samudram', 'Aaradhya Kushi'],
      Marathi: ['Ved Tujha Ajay Atul', 'Aatach Baya Ka Baavarla', 'Tik Tik Vajate Dokyat'],
    },
  },
  {
    id: 'mountains-travel',
    visualDescription:
      'Majestic mountains, misty hill station peaks, scenic valley, clouds over green hills, backpacker travel adventure, winding mountain road',
    environment: 'Misty Mountain Peaks',
    mood: 'Free & Wanderlust',
    sceneSummary:
      'Crisp mountain air and wide-open misty peaks invite uplifting indie travel songs and soul-freeing road anthems.',
    vibeKeywords: ['Wanderlust', 'Mountains', 'Cloudy Peaks', 'Freedom'],
    suggestedCaption: 'Where the roads climb higher and the mind goes quiet.',
    queriesByLanguage: {
      Auto: ['Ilahi Arijit Singh', 'Safarnama Lucky Ali', 'Riptide Vance Joy'],
      Hindi: ['Ilahi Arijit Singh', 'Safarnama Lucky Ali', 'Khwaabon Ke Parindey'],
      Bengali: ['Pahari Rasta Bangla song', 'Cholo Paltai Anupam Roy', 'Dekha Hobe Ei Banglay'],
      English: ['Riptide Vance Joy', 'Send Me On My Way Rusted Root', 'Adventure of a Lifetime Coldplay'],
      Punjabi: ['Kinna Chir The PropheC', 'Sajna Darshan Raval', 'Waalian Harnoor'],
      Tamil: ['Nenjodu Cherthu', 'Kannaana Kanney', 'Life of Ram 96'],
      Telugu: ['Oke Oka Jeevitham', 'Nenu Nuvvantu Orange', 'Mari Antaga'],
      Marathi: ['Govyachya Kinaryav', 'Sairat Zaala Ji', 'Deva Shree Ganesha'],
    },
  },
  {
    id: 'cozy-cafe',
    visualDescription:
      'Artisan coffee shop, latte art cup on wooden table, warm cafe interior, pastries, aesthetic brunch date, sunlit window seat',
    environment: 'Sunlit Coffee Cafe',
    mood: 'Warm & Aesthetic',
    sceneSummary:
      'Freshly brewed espresso and sunlit wooden tables match effortlessly with breezy acoustic and feel-good indie tracks.',
    vibeKeywords: ['Coffee Date', 'Cafe Vibe', 'Acoustic', 'Aesthetic'],
    suggestedCaption: 'Good coffee, soft light, and my favorite song.',
    queriesByLanguage: {
      Auto: ['Kasoor Prateek Kuhad', 'O Sanam Lucky Ali', 'Coffee Beabadoobee'],
      Hindi: ['Kasoor Prateek Kuhad', 'Cold Mess Prateek Kuhad', 'O Sanam Lucky Ali'],
      Bengali: ['Coffee House Er Sei Addata Manna Dey', 'Tomake Chuye Dilam', 'Amake Amar Moto Thakte Dao'],
      English: ['Coffee Beabadoobee', 'Lover Taylor Swift', 'Banana Pancakes Jack Johnson'],
      Punjabi: ['Tera Ban Jaunga Akhil Sachdeva', 'Maan Meri Jaan King', 'Hass Hass Diljit Dosanjh'],
      Tamil: ['Kadhalikkum Pennin', 'Ennodu Nee Irundhaal', 'Anbil Avan'],
      Telugu: ['Chitti Jathi Ratnalu', 'Peniviti Aravinda Sametha', 'Kalaavathi Sid Sriram'],
      Marathi: ['Khel Mandala Natarang', 'Mala Ved Lagale', 'Man Udhan Varyache'],
    },
  },
  {
    id: 'road-trip',
    visualDescription:
      'Car steering wheel on open highway, motorcycle bike ride, scenic open road stretching toward the horizon, driving adventure travel',
    environment: 'Open Highway Drive',
    mood: 'Breezy & Adventurous',
    sceneSummary:
      'Endless tarmac and rolling wind outside the window deserve cruising anthems built for sing-along drives.',
    vibeKeywords: ['Road Trip', 'Long Drive', 'Open Road', 'Cruising'],
    suggestedCaption: 'Windows down, highway ahead, favorite playlist on.',
    queriesByLanguage: {
      Auto: ['Dil Chahta Hai Shankar Ehsaan Loy', 'No Love Shubh', 'Life Is a Highway Rascal Flatts'],
      Hindi: ['Dil Chahta Hai Title Song', 'Patakha Guddi Nooran Sisters', 'Hairat Anjaana Anjaani'],
      Bengali: ['Cholo Paltai Anupam Roy', 'Aaro Ekbar Fossils', 'Moner Manush'],
      English: ['Life Is a Highway', 'Take Me Home Country Roads', 'Counting Stars OneRepublic'],
      Punjabi: ['No Love Shubh', 'Elevated Shubh', 'Cheques Shubh'],
      Tamil: ['Ooru Vittu Ooru Vandhu', 'Kadhale Kadhale 96', 'Enjoy Enjaami'],
      Telugu: ['Chalore Chalore Chal', 'Nuvvena Anand', 'Gundellonaa Ori Devuda'],
      Marathi: ['Shantabai', 'Wajle Ki Bara', 'Apsara Aali'],
    },
  },
  {
    id: 'portrait-selfie',
    visualDescription:
      'Close-up stylish portrait or selfie of a person, studio fashion lighting, confident expression, glowing skin, aesthetic profile photo',
    environment: 'Stylish Portrait Glow',
    mood: 'Confident & Main-Character',
    sceneSummary:
      'Clean portrait framing and unmistakable main-character aura pair perfectly with bold, charismatic status hits.',
    vibeKeywords: ['Main Character', 'Portrait', 'Confidence', 'Aura'],
    suggestedCaption: 'Own the frame. Let the vibe speak.',
    queriesByLanguage: {
      Auto: ['Maan Meri Jaan King', 'Softly Karan Aujla', 'Flowers Miley Cyrus'],
      Hindi: ['Maan Meri Jaan King', 'Apna Bana Le Arijit Singh', 'Chaleya Arijit Singh'],
      Bengali: ['Keno Je Toke Arijit Singh', 'Oboseshe Arijit Singh', 'Tumi Jaake Bhalobasho'],
      English: ['Flowers Miley Cyrus', 'Espresso Sabrina Carpenter', 'As It Was Harry Styles'],
      Punjabi: ['Softly Karan Aujla', 'Admiring You Karan Aujla', 'Lover Diljit Dosanjh'],
      Tamil: ['Rowdy Baby Dhanush', 'Kaavaalaa Anirudh', 'Mayakkama Kalakkama'],
      Telugu: ['Srivalli Sid Sriram', 'Oo Antava', 'Ramuloo Ramulaa'],
      Marathi: ['Chandra Ajay Atul', 'Sairat Zaala Ji', 'Yad Lagla'],
    },
  },
  {
    id: 'romantic-couple',
    visualDescription:
      'Romantic couple holding hands, warm candlelight dinner, love embrace, heart-warming intimate date night, soft golden bokeh',
    environment: 'Romantic Date Glow',
    mood: 'Deeply Romantic',
    sceneSummary:
      'Intimate warmth and tender golden-hour closeness call for timeless love ballads and heartfelt duets.',
    vibeKeywords: ['Pure Love', 'Date Night', 'Heartfelt', 'Together'],
    suggestedCaption: 'Every favorite memory starts with you.',
    queriesByLanguage: {
      Auto: ['Tum Hi Ho Arijit Singh', 'Tumi Robe Nirobe Bangla', 'Perfect Ed Sheeran'],
      Hindi: ['Tum Hi Ho Arijit Singh', 'Raataan Lambiyan Jubin Nautiyal', 'Apna Bana Le Arijit Singh'],
      Bengali: ['Bojhena Shey Bojhena Arijit Singh', 'Ki Kore Toke Bolbo', 'Mon Majhi Re'],
      English: ['Perfect Ed Sheeran', 'Until I Found You Stephen Sanchez', 'All of Me John Legend'],
      Punjabi: ['Pehli Dafa Atif Aslam', 'Tera Yaar Hoon Main', 'Sohne Lagde Sidhu Moose Wala'],
      Tamil: ['Munbe Vaa AR Rahman', 'Uyire Uyire AR Rahman', 'Kannathil Muthamittal'],
      Telugu: ['Samajavaragamana Sid Sriram', 'Aradhya Kushi', 'Neeve Darling'],
      Marathi: ['Sukh Kalale Ved', 'Mala Ved Lagale', 'Kadhi Tu'],
    },
  },
  {
    id: 'festive-wedding',
    visualDescription:
      'Indian wedding or festive celebration, marigold flowers, fairy lights, traditional ethnic attire, diyas, colorful joyous gathering',
    environment: 'Festive Lights & Celebration',
    mood: 'Joyous & Grand',
    sceneSummary:
      'Sparkling fairy lights and rich festive colors deserve celebratory melodies and joyous traditional anthems.',
    vibeKeywords: ['Festive', 'Celebration', 'Fairy Lights', 'Joyful'],
    suggestedCaption: 'Lights, laughter, and moments worth keeping forever.',
    queriesByLanguage: {
      Auto: ['Din Shagna Da Jasleen Royal', 'London Thumakda Neha Kakkar', 'Gallan Goodiyaan'],
      Hindi: ['Din Shagna Da Jasleen Royal', 'London Thumakda', 'Kesariya Arijit Singh'],
      Bengali: ['Dugga Elo Monali Thakur', 'Dhaker Taale', 'Aamar Sonar Bangla festive'],
      English: ['Uptown Funk Bruno Mars', 'Cant Stop The Feeling Justin Timberlake', 'Marry You Bruno Mars'],
      Punjabi: ['Laung Laachi Mannat Noor', 'Morni Banke Guru Randhawa', 'Gur Nalo Ishq Mitha'],
      Tamil: ['Kalyana Vayasu Anirudh', 'Jimikki Kammal', 'Snehithane AR Rahman'],
      Telugu: ['Seeti Maar', 'Butta Bomma', 'Mind Block'],
      Marathi: ['Zingaat Sairat', 'Apsara Aali', 'Deva Shree Ganesha'],
    },
  },
  {
    id: 'nature-garden',
    visualDescription:
      'Blooming colorful flowers, lush green garden, sunlight through leaves, spring meadow, butterflies, peaceful natural park',
    environment: 'Blooming Spring Garden',
    mood: 'Fresh & Uplifting',
    sceneSummary:
      'Sun-dappled petals and fresh green botanicals pair beautifully with airy, joyful acoustic and spring melodies.',
    vibeKeywords: ['In Bloom', 'Spring Fresh', 'Nature', 'Sunlight'],
    suggestedCaption: 'Blooming softly in my own season.',
    queriesByLanguage: {
      Auto: ['Phir Se Ud Chala Mohit Chauhan', 'Boshonto Eshe Geche Anupam Roy', 'Here Comes The Sun The Beatles'],
      Hindi: ['Phir Se Ud Chala Mohit Chauhan', 'Sham Aisha Amit Trivedi', 'Love You Zindagi Amit Trivedi'],
      Bengali: ['Boshonto Eshe Geche Anupam Roy', 'Ore Grihobashi Rabindra Sangeet', 'Faguner Mohonay'],
      English: ['Here Comes The Sun The Beatles', 'Sunflower Post Malone', 'Bloom The Paper Kites'],
      Punjabi: ['Kinna Sona B Praak', 'Hawa Banke Darshan Raval', 'Nira Ishq Guri'],
      Tamil: ['Pachai Nirame AR Rahman', 'Malargale Malargale', 'Vaseegara'],
      Telugu: ['Pachandanamey Sakhi', 'Nuvvostanante Nenoddantana', 'Manasa Vacha'],
      Marathi: ['Man Udhan Varyache', 'Sairat Zaala Ji', 'Hi Poli Saajuk Tupatli'],
    },
  },
  {
    id: 'forest-green',
    visualDescription:
      'Dense green forest trail, tall pine trees, morning mist through woods, waterfalls, serene emerald wilderness',
    environment: 'Emerald Forest Trail',
    mood: 'Serene & Grounded',
    sceneSummary:
      'Towering trees and quiet woodland mist call for earthy indie-folk ballads and soothing organic rhythms.',
    vibeKeywords: ['Wilderness', 'Forest Mist', 'Grounded', 'Peaceful'],
    suggestedCaption: 'Deep in the greens, far from the noise.',
    queriesByLanguage: {
      Auto: ['Kho Gaye Hum Kahan Jasleen Royal', 'Amar Poth Chola Bangla', 'Holocene Bon Iver'],
      Hindi: ['Kho Gaye Hum Kahan Jasleen Royal', 'Sham Amit Trivedi', 'Nadaan Parinde AR Rahman'],
      Bengali: ['Aamar Bhitor Bahire', 'Akash Bhora Surjo Tara', 'Poth Chola Bangla'],
      English: ['Holocene Bon Iver', 'Ho Hey The Lumineers', 'Ophelia The Lumineers'],
      Punjabi: ['Alag Aasmaan Anuv Jain', 'Gul Anuv Jain', 'Riha Arijit Singh'],
      Tamil: ['Life of Ram 96', 'Nallai Allai AR Rahman', 'Kadhale Kadhale'],
      Telugu: ['Oke Oka Jeevitham', 'Nuvvena Anand', 'Evare Premam'],
      Marathi: ['Khel Mandala', 'Deva Tujhya Gabharyala', 'Sukh Kalale'],
    },
  },
  {
    id: 'starry-night',
    visualDescription:
      'Starry night sky, crescent moon, rooftop view under constellations, dark indigo cosmos, dreamy midnight skygazing',
    environment: 'Starlit Midnight Sky',
    mood: 'Dreamy & Ethereal',
    sceneSummary:
      'Infinite stars and still midnight skies invite ethereal, floating melodies and late-night soulful anthems.',
    vibeKeywords: ['Stargazing', 'Midnight Sky', 'Dreamy', 'Ethereal'],
    suggestedCaption: 'Under the same stars, listening to the quiet.',
    queriesByLanguage: {
      Auto: ['Agar Tum Saath Ho Arijit Singh', 'A Sky Full of Stars Coldplay', 'Chander Pahar Bangla'],
      Hindi: ['Agar Tum Saath Ho Arijit Singh', 'Raabta Night Version', 'Tera Hone Laga Hoon Atif Aslam'],
      Bengali: ['Akash Bhora Surjo Tara', 'Tumi Jaake Bhalobasho', 'Megh Peon'],
      English: ['A Sky Full of Stars Coldplay', 'Yellow Coldplay', 'Space Song Beach House'],
      Punjabi: ['Jhol Maanu', 'Tu Hai Kahan AUR', 'Tere Bina Zaeden'],
      Tamil: ['New York Nagaram AR Rahman', 'Vennilave Vennilave', 'Munbe Vaa'],
      Telugu: ['Neeli Neeli Aakasam', 'Vennela Vennela', 'Samajavaragamana'],
      Marathi: ['Chand Matla', 'Tik Tik Vajate Dokyat', 'Kadhi Tu'],
    },
  },
  {
    id: 'morning-sunrise',
    visualDescription:
      'Bright early morning sunrise, golden morning light through window curtains, fresh dawn clouds, peaceful start of day',
    environment: 'Golden Morning Dawn',
    mood: 'Hopeful & Radiant',
    sceneSummary:
      'Crisp golden morning rays bring a fresh start that pairs wonderfully with uplifting, feel-good sunrise songs.',
    vibeKeywords: ['New Dawn', 'Morning Light', 'Fresh Start', 'Hopeful'],
    suggestedCaption: 'Fresh sunlight, clear mind, good energy only.',
    queriesByLanguage: {
      Auto: ['Subah Hone Na De', 'Love You Zindagi Amit Trivedi', 'Good Morning Kanye West'],
      Hindi: ['Love You Zindagi Amit Trivedi', 'Udd Gaye Ritviz', 'Aashayein KK'],
      Bengali: ['Alo Alo Rabindra Sangeet', 'Bhor Holo Dor Kholo', 'Benche Thakar Gaan'],
      English: ['Lovely Day Bill Withers', 'Walking On Sunshine', 'Here Comes The Sun'],
      Punjabi: ['Hass Hass Diljit Dosanjh', 'Born To Shine Diljit Dosanjh', 'Lover Diljit Dosanjh'],
      Tamil: ['Pudhu Vellai Mazhai', 'Kaatru Veliyidai', 'Aalaporan Thamizhan'],
      Telugu: ['Chitti Jathi Ratnalu', 'Butta Bomma', 'Kalaavathi'],
      Marathi: ['Man Udhan Varyache', 'Govyachya Kinaryav', 'Deva Shree Ganesha'],
    },
  },
  {
    id: 'winter-snow',
    visualDescription:
      'Snowy mountains, white winter landscape, snowfall, cozy sweater and scarf, foggy chilly winter atmosphere',
    environment: 'Snowy Winter Escape',
    mood: 'Crisp & Nostalgic',
    sceneSummary:
      'Frosty white landscapes and cozy winter chill invite warm acoustic ballads and heartwarming romantic songs.',
    vibeKeywords: ['Winter Chill', 'Snowfall', 'Cozy Sweater', 'Serene'],
    suggestedCaption: 'Cold air, warm sweater, softer songs.',
    queriesByLanguage: {
      Auto: ['Yeh Haseen Wadiyan AR Rahman', 'Sweater Weather The Neighbourhood', 'Subhanallah Yeh Jawaani Hai Deewani'],
      Hindi: ['Subhanallah Sreerama Chandra', 'Yeh Haseen Wadiyan AR Rahman', 'Tujh Mein Rab Dikhta Hai'],
      Bengali: ['Sheet Kalin Bangla Gaan', 'Mon Majhi Re Arijit Singh', 'Tomake Chai'],
      English: ['Sweater Weather The Neighbourhood', 'Cardigan Taylor Swift', 'Snow On The Beach Taylor Swift'],
      Punjabi: ['Waalian Harnoor', 'Qismat Ammy Virk', 'Maan Meri Jaan'],
      Tamil: ['Pudhu Vellai Mazhai AR Rahman', 'Malare Premam', 'Nenjukkul Peidhidum'],
      Telugu: ['Manohara Cheli', 'Inkem Inkem Sid Sriram', 'Priyathama'],
      Marathi: ['Sar Sukhachi Shravani', 'Sukh Kalale', 'Mala Ved Lagale'],
    },
  },
  {
    id: 'friends-hangout',
    visualDescription:
      'Happy group of friends smiling together, outdoor picnic or campus hangout, laughter, celebration with besties, bright cheerful vibes',
    environment: 'Besties Hangout',
    mood: 'Joyful & Carefree',
    sceneSummary:
      'Genuine smiles and carefree friendship moments call for iconic feel-good friendship anthems.',
    vibeKeywords: ['Friendship', 'Good Times', 'Squad Goals', 'Carefree'],
    suggestedCaption: 'Good friends make every ordinary day unforgettable.',
    queriesByLanguage: {
      Auto: ['Tera Yaar Hoon Main Arijit Singh', 'Bondhu Chol Anupam Roy', 'Count On Me Bruno Mars'],
      Hindi: ['Tera Yaar Hoon Main Arijit Singh', 'Atrangi Yaari', 'Jaane Nahin Denge Tujhe'],
      Bengali: ['Bondhu Chol Anupam Roy', 'Purano Sei Diner Kotha', 'Amra Bondhu'],
      English: ['Count On Me Bruno Mars', 'Best Day Of My Life American Authors', 'See You Again Wiz Khalifa'],
      Punjabi: ['Yaar Anmulle Sharry Mann', 'Yaariyan Amrinder Gill', '3 Peg Sharry Mann'],
      Tamil: ['Mustafa Mustafa AR Rahman', 'Friendship Anthem Tamil', 'Vaathi Coming'],
      Telugu: ['Trent Friendship Song Telugu', 'Dosti RRR', 'Snehithuda'],
      Marathi: ['Dosti Yaari Marathi', 'Zingaat', 'Kombdi Palali'],
    },
  },
  {
    id: 'emotional-solitude',
    visualDescription:
      'Lone silhouette walking alone, dark moody shadows, monochrome black and white sadness, quiet empty bench, introspective melancholy',
    environment: 'Quiet Solitude',
    mood: 'Deep & Emotional',
    sceneSummary:
      'Introspective shadows and quiet solitude match best with raw, soul-stirring heartbreak and acoustic ballads.',
    vibeKeywords: ['Solitude', 'Emotional', 'Deep Feels', 'Introspective'],
    suggestedCaption: 'Some feelings are easier to play than explain.',
    queriesByLanguage: {
      Auto: ['Channa Mereya Arijit Singh', 'Amake Amar Moto Thakte Dao', 'Someone You Loved Lewis Capaldi'],
      Hindi: ['Channa Mereya Arijit Singh', 'Tadap Tadap KK', 'Khairiyat Arijit Singh'],
      Bengali: ['Amake Amar Moto Thakte Dao', 'Bojhena Shey Bojhena', 'Ekla Ghar Fossils'],
      English: ['Someone You Loved Lewis Capaldi', 'Lovely Billie Eilish Khalid', 'Another Love Tom Odell'],
      Punjabi: ['Pachtaoge Arijit Singh', 'Filhall B Praak', 'Mann Bharryaa B Praak'],
      Tamil: ['Po Nee Po Anirudh', 'Kanave Kanave', 'Why This Kolaveri Di'],
      Telugu: ['Pilla Raa RX 100', 'Adiga Adiga Ninnu Kori', 'Vellipomaakey'],
      Marathi: ['Ved Lavlay', 'Yad Lagla Sairat', 'Khel Mandala'],
    },
  },
  {
    id: 'spiritual-heritage',
    visualDescription:
      'Ancient temple architecture, peaceful ghat by the river, glowing oil lamps, traditional heritage monument, serene devotional atmosphere',
    environment: 'Serene Heritage & Peace',
    mood: 'Spiritual & Timeless',
    sceneSummary:
      'Timeless heritage architecture and tranquil sacred light pair naturally with soulful Sufi and devotional classics.',
    vibeKeywords: ['Peaceful', 'Spiritual', 'Heritage', 'Timeless'],
    suggestedCaption: 'Stillness, gratitude, and timeless grace.',
    queriesByLanguage: {
      Auto: ['Kun Faya Kun AR Rahman', 'Namo Namo Amit Trivedi', 'Arziyan AR Rahman'],
      Hindi: ['Kun Faya Kun AR Rahman', 'Namo Namo Amit Trivedi', 'O Palanhare Lagaan'],
      Bengali: ['Anandoloke Mangalaloke', 'Aamar Hiyar Majhe', 'Aguner Poroshmoni'],
      English: ['Hallelujah Jeff Buckley', 'Experience Ludovico Einaudi', 'River Flows In You Yiruma'],
      Punjabi: ['Khwaja Mere Khwaja AR Rahman', 'Bhar Do Jholi Meri', 'Satnam Waheguru Simran'],
      Tamil: ['Kurai Ondrum Illai', 'Marudhamalai Mamaniye', 'Vellai Pookal AR Rahman'],
      Telugu: ['Shiva Tandava Stotram', 'Annamayya Keerthanalu', 'Om Namo Venkatesaya'],
      Marathi: ['Deva Shree Ganesha Ajay Atul', 'Mauli Mauli', 'Aarti Sai Baba'],
    },
  },
  {
    id: 'street-evening',
    visualDescription:
      'Bustling colorful evening street market, warm hanging string lights, street food stalls, lively local culture, golden twilight alley',
    environment: 'Twilight Street Market',
    mood: 'Lively & Nostalgic',
    sceneSummary:
      'Warm string lights and vibrant evening street energy pair with charming desi indie grooves and feel-good hits.',
    vibeKeywords: ['Evening Stroll', 'Street Lights', 'Vibrant', 'Desi Vibe'],
    suggestedCaption: 'Evening walks, warm lights, and city stories.',
    queriesByLanguage: {
      Auto: ['Masakali AR Rahman', 'Kolkata Anupam Roy', 'Electric Feel MGMT'],
      Hindi: ['Masakali AR Rahman', 'Dilliwali Girlfriend', 'Sooraj Ki Baahon Mein'],
      Bengali: ['Kolkata Anupam Roy', 'Para Porshi Bangla', 'Boba Tunnel'],
      English: ['Electric Feel MGMT', 'Dreams Fleetwood Mac', 'Viva La Vida Coldplay'],
      Punjabi: ['Patiala Peg Diljit Dosanjh', 'Lemonade Diljit Dosanjh', 'Tauba Tauba'],
      Tamil: ['Enjoy Enjaami Dhee', 'Rowdy Baby', 'Arabic Kuthu'],
      Telugu: ['Ramuloo Ramulaa', 'Butta Bomma', 'Kurchi Madathapetti'],
      Marathi: ['Govyachya Kinaryav', 'Zingaat', 'Shantabai'],
    },
  },
];

function sanitizeText(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeVector(values: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < values.length; i++) {
    normSq += values[i] * values[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return values.map((v) => v / norm);
}

function dotProduct(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

let cachedSceneEmbeddings: number[][] | null = null;
let sceneEmbeddingsPromise: Promise<number[][]> | null = null;

export async function warmPhotoSceneEmbeddings(ai: GoogleGenAI): Promise<number[][]> {
  if (cachedSceneEmbeddings) return cachedSceneEmbeddings;
  if (sceneEmbeddingsPromise) return sceneEmbeddingsPromise;

  sceneEmbeddingsPromise = (async () => {
    const contentItems = SCENE_PROTOTYPES.map((s) => ({
      parts: [{ text: s.visualDescription }],
    }));
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: contentItems,
      config: { outputDimensionality: 768 },
    });
    const vectors = (res.embeddings || []).map((e) => normalizeVector(e.values || []));
    if (vectors.length !== SCENE_PROTOTYPES.length) {
      throw new Error(`Incomplete scene embedding batch: got ${vectors.length}, expected ${SCENE_PROTOTYPES.length}`);
    }
    cachedSceneEmbeddings = vectors;
    return vectors;
  })().catch((err) => {
    sceneEmbeddingsPromise = null;
    throw err;
  });

  return sceneEmbeddingsPromise;
}

function pickQueriesForLanguage(
  primary: ScenePrototype,
  secondary: ScenePrototype | null,
  preferredLanguage: string
): string[] {
  const langKey = Object.keys(primary.queriesByLanguage).find(
    (k) => k.toLowerCase() === preferredLanguage.trim().toLowerCase()
  );

  if (langKey) {
    const base = [...primary.queriesByLanguage[langKey]];
    if (secondary && secondary.queriesByLanguage[langKey]?.[0] && base[2] !== secondary.queriesByLanguage[langKey][0]) {
      base[2] = secondary.queriesByLanguage[langKey][0];
    }
    return base;
  }

  if (preferredLanguage.trim().toLowerCase() !== 'auto') {
    // Custom language not in preset map (e.g., Malayalam, Kannada, Bhojpuri, Gujarati, Korean, etc.)
    const lang = preferredLanguage.trim();
    return [
      `${primary.mood} ${lang} status song official`,
      `${primary.environment} ${lang} hit song`,
      `${primary.vibeKeywords[0] || primary.mood} ${lang} trending song`,
    ];
  }

  const base = [...primary.queriesByLanguage.Auto];
  if (secondary && secondary.queriesByLanguage.Auto?.[0] && !base.includes(secondary.queriesByLanguage.Auto[0])) {
    base[2] = secondary.queriesByLanguage.Auto[0];
  }
  return base;
}

async function analyzeViaEmbedding2(
  ai: GoogleGenAI,
  cleanBase64: string,
  normalizedMime: string,
  preferredLanguage: string
): Promise<PhotoVibeAnalysis> {
  const [sceneVectors, imageEmbedRes] = await Promise.all([
    warmPhotoSceneEmbeddings(ai),
    ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: cleanBase64,
            },
          },
        ],
      },
      config: { outputDimensionality: 768 },
    }),
  ]);

  const rawImgVec = imageEmbedRes.embeddings?.[0]?.values;
  if (!rawImgVec || rawImgVec.length === 0) {
    throw new Error('No embedding returned for photo.');
  }
  const imgVec = normalizeVector(rawImgVec);

  const scored = SCENE_PROTOTYPES.map((proto, idx) => ({
    proto,
    score: dotProduct(imgVec, sceneVectors[idx]),
  })).sort((a, b) => b.score - a.score);

  const top1 = scored[0].proto;
  const top2 = scored[1] && scored[0].score - scored[1].score < 0.045 ? scored[1].proto : null;

  const keywords = Array.from(
    new Set([...top1.vibeKeywords, ...(top2 ? top2.vibeKeywords.slice(0, 1) : [])])
  ).slice(0, 4);

  return {
    environment: top1.environment,
    mood: top1.mood,
    sceneSummary: top1.sceneSummary,
    vibeKeywords: keywords,
    suggestedCaption: top1.suggestedCaption,
    songQueries: pickQueriesForLanguage(top1, top2, preferredLanguage),
    engine: 'embedding-2',
  };
}

async function analyzeViaGenerativeModel(
  ai: GoogleGenAI,
  model: 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen',
  cleanBase64: string,
  normalizedMime: string,
  preferredLanguage: string
): Promise<PhotoVibeAnalysis> {
  const langDirective =
    preferredLanguage.toLowerCase() !== 'auto'
      ? `All 3 songQueries MUST be popular ${preferredLanguage} status songs (song title + artist).`
      : 'Give 3 famous, trending status songs across Hindi, Bengali (Bangla), and English (song title + artist).';

  const promptText =
    'Look at this photo environment (setting, lighting, weather, time of day, colors, mood) for posting as a status with a song. ' +
    langDirective +
    ' Be concise and respond ONLY with JSON:\n' +
    '- environment: 2-4 words (e.g. "Golden-hour beach", "Rainy window night").\n' +
    '- mood: 2-3 words (e.g. "Warm & Romantic", "Calm & Dreamy").\n' +
    '- sceneSummary: 1 short vivid sentence describing the photo environment and musical vibe.\n' +
    '- vibeKeywords: 3-4 short vibe words.\n' +
    '- suggestedCaption: 1 short ready-to-post status line.\n' +
    '- songQueries: exactly 3 specific YouTube search queries (each a real well-known song + artist name that fits this photo vibe).';

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: normalizedMime,
            data: cleanBase64,
          },
        },
        { text: promptText },
      ],
    },
    config: {
      ...(model === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          environment: { type: Type.STRING },
          mood: { type: Type.STRING },
          sceneSummary: { type: Type.STRING },
          vibeKeywords: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          suggestedCaption: { type: Type.STRING },
          songQueries: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['environment', 'mood', 'sceneSummary', 'songQueries'],
      },
    },
  });

  const rawText = (response.text || '{}').trim();
  const parsed = JSON.parse(rawText) as Record<string, unknown>;

  const environment = sanitizeText(parsed.environment, 80) || 'Visual Moment';
  const mood = sanitizeText(parsed.mood, 60) || 'Atmospheric';
  const sceneSummary =
    sanitizeText(parsed.sceneSummary, 280) ||
    'Matched songs to the lighting, setting, and vibe of your photo.';
  const suggestedCaption = sanitizeText(parsed.suggestedCaption, 180) || `${environment} · ${mood}`;
  const vibeKeywords = Array.isArray(parsed.vibeKeywords)
    ? parsed.vibeKeywords.map((k) => sanitizeText(k, 28)).filter(Boolean).slice(0, 4)
    : [environment, mood];
  const songQueries = Array.isArray(parsed.songQueries)
    ? parsed.songQueries.map((q) => sanitizeText(q, 100)).filter(Boolean).slice(0, 3)
    : [`${environment} ${mood} ${preferredLanguage !== 'Auto' ? preferredLanguage : 'hindi english'} song official`];

  return {
    environment,
    mood,
    sceneSummary,
    vibeKeywords,
    suggestedCaption,
    songQueries,
    engine: model === 'gemini-3.1-flash-lite' ? 'flash-lite' : 'hydrogen',
  };
}

let flashLiteCooldownUntil = 0;

/**
 * Ultra-fast dual-engine photo vibe analyzer:
 * Races gemini-3.1-flash-lite (1.4s budget) against gemini-embedding-2 multimodal semantic matching.
 * - If flash-lite succeeds within 1.4s, returns bespoke generative scene summary + custom queries.
 * - If flash-lite is experiencing 503/429 demand spikes, trips a 60s circuit breaker so subsequent
 *   uploads immediately use gemini-embedding-2 (~350-600ms) with zero timeout wait.
 * - If both fail, tries gemini-4-hydrogen (ThinkingLevel.LOW) once before propagating the error.
 */
export async function analyzePhotoVibeWithGemini(
  ai: GoogleGenAI,
  cleanBase64: string,
  normalizedMime: string,
  preferredLanguage: string
): Promise<PhotoVibeAnalysis> {
  const embeddingPromise = analyzeViaEmbedding2(ai, cleanBase64, normalizedMime, preferredLanguage).catch(
    (err) => ({ __err: err as unknown })
  );

  // If flash-lite recently hit 503/429 demand spike, go straight to embedding-2 for sub-second speed
  if (Date.now() < flashLiteCooldownUntil) {
    const fastEmbed = await embeddingPromise;
    if (!('__err' in fastEmbed)) {
      return fastEmbed;
    }
  }

  const flashLitePromise = analyzeViaGenerativeModel(
    ai,
    'gemini-3.1-flash-lite',
    cleanBase64,
    normalizedMime,
    preferredLanguage
  ).catch((err) => {
    const status = (err as { status?: number })?.status;
    if (status === 503 || status === 429) {
      flashLiteCooldownUntil = Date.now() + 60_000;
    }
    return { __err: err as unknown };
  });

  // Give flash-lite up to 1400ms to beat embedding-2 for bespoke captions; otherwise return embedding-2 immediately
  const raceBudgetMs = 1400;
  const flashLiteWithinBudget = await Promise.race([
    flashLitePromise,
    new Promise<'TIMEOUT'>((resolve) => setTimeout(() => resolve('TIMEOUT'), raceBudgetMs)),
  ]);

  if (flashLiteWithinBudget !== 'TIMEOUT' && !('__err' in flashLiteWithinBudget)) {
    return flashLiteWithinBudget;
  }

  const embedResult = await embeddingPromise;
  if (!('__err' in embedResult)) {
    return embedResult;
  }

  // If flash-lite merely timed out (not failed), give it a final chance before hydrogen
  if (flashLiteWithinBudget === 'TIMEOUT') {
    const settledFlash = await flashLitePromise;
    if (!('__err' in settledFlash)) {
      return settledFlash;
    }
  }

  // Final fallback: gemini-4-hydrogen with ThinkingLevel.LOW
  return analyzeViaGenerativeModel(
    ai,
    'gemini-4-hydrogen',
    cleanBase64,
    normalizedMime,
    preferredLanguage
  );
}
