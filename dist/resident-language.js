import {MOMENTS} from './resident-moments.js';

const words = {
  'English': 'English', 'বাংলা': 'বাংলা',
  "What's happening for them?": 'তাঁর কী ঘটছে?',
  'They are moving soon': 'তিনি শিগগিরই বাড়ি বদলাবেন', 'They are mid-move': 'তিনি এখন বাড়ি বদলাচ্ছেন',
  'They just moved': 'তিনি সদ্য বাড়ি বদলেছেন', 'They already live here': 'তিনি আগে থেকেই এখানে থাকেন',
  'Something changed for them': 'তাঁর পরিস্থিতি বদলেছে', 'They cannot pay': 'তিনি টাকা দিতে পারছেন না',
  'They are being chased': 'তাঁর কাছে বকেয়া টাকা চাওয়া হচ্ছে', 'Who lives with them?': 'তাঁর সঙ্গে কারা থাকেন?',
  'They are a single parent; children under 18': 'তিনি একক অভিভাবক; সন্তানরা ১৮ বছরের কম বয়সী',
  'Is money tight for them?': 'তাঁর টাকার অসুবিধা হচ্ছে?',
  "What's the postcode?": 'পোস্টকোড কী?', "What's the new home's postcode?": 'নতুন বাড়ির পোস্টকোড কী?',
  "What's the home's postcode?": 'বাড়ির পোস্টকোড কী?',
  'Postcode — used only in this tab': 'পোস্টকোড — শুধু এই ট্যাবে ব্যবহার হবে',
  'Choose the council myself / postcode unknown': 'নিজে কাউন্সিল বেছে নেব / পোস্টকোড জানি না',
  'Somewhere else / not sure': 'অন্য কোথাও / নিশ্চিত নই',
  'Enter the full postcode of the new home. We will match it against the official postcode directory.':
    'নতুন বাড়ির পুরো পোস্টকোড লিখুন। সরকারি পোস্টকোড তালিকার সঙ্গে মিলিয়ে দেখা হবে।',
  'Enter the full postcode. We will match it against the official postcode directory; no account number is needed.':
    'পুরো পোস্টকোড লিখুন। সরকারি তালিকার সঙ্গে মিলিয়ে দেখা হবে; অ্যাকাউন্ট নম্বর লাগবে না।',
  'A little more about this': 'এ সম্পর্কে আরও কিছু তথ্য', 'About the move': 'বাড়ি বদল সম্পর্কে',
  'About the notice': 'নোটিশ সম্পর্কে', 'What has changed?': 'কী পরিবর্তন হয়েছে?', 'What help is needed?': 'কী সাহায্য দরকার?',
  'Moving date, if known (optional)': 'বাড়ি বদলের তারিখ জানা থাকলে (ইচ্ছাধীন)',
  'Address you are leaving or left (optional)': 'যে ঠিকানা ছাড়ছেন বা ছেড়েছেন (ইচ্ছাধীন)',
  'Council for that old home, if known': 'পুরোনো বাড়ির কাউন্সিল জানা থাকলে', 'Another council': 'অন্য কাউন্সিল',
  'What have you received?': 'আপনি কী পেয়েছেন?', 'A reminder': 'একটি রিমাইন্ডার', 'A final notice': 'চূড়ান্ত নোটিশ',
  'A court summons': 'আদালতের সমন', 'An enforcement or bailiff notice': 'এনফোর্সমেন্ট বা বেলিফের নোটিশ',
  'A date printed on the notice (optional)': 'নোটিশে ছাপা একটি তারিখ (ইচ্ছাধীন)',
  'What changed?': 'কী বদলেছে?', 'A flatmate left': 'একজন সহবাসী চলে গেছেন', 'A flatmate joined': 'নতুন একজন সহবাসী এসেছেন',
  "Someone's student status changed": 'কারও শিক্ষার্থীর অবস্থা বদলেছে', 'My income changed': 'আমার আয় বদলেছে',
  'Which situation do you need help with?': 'কোন পরিস্থিতি নিয়ে সাহায্য দরকার?',
  'Who lives there, in your own words?': 'সেখানে কারা থাকেন, ইংরেজিতে নিজের ভাষায় লিখুন',
  'Change these details': 'এই তথ্য বদলান', 'Choose': 'বেছে নিন', 'One': 'একজন', 'Two or more': 'দুই বা বেশি',
  'None': 'কেউ নন', 'All': 'সবাই', 'Some, but not all': 'কয়েকজন, সবাই নন', 'Use my description': 'আমার বর্ণনা ব্যবহার করুন',
  'Are any of those adults full-time students?': 'ওই প্রাপ্তবয়স্কদের কেউ কি পূর্ণকালীন শিক্ষার্থী?',
  'How many adults aged 18 or over live there, including you (or the person you are helping)?':
    'আপনিসহ (বা যাঁকে সাহায্য করছেন তাঁকে নিয়ে) ১৮ বছর বা বেশি বয়সী কতজন সেখানে থাকেন?',
  'A flatmate left; I’m unsure who should be billed': 'সহবাসী চলে গেছেন; কার নামে বিল হবে নিশ্চিত নই',
  'Open a saved case or draft a letter': 'সংরক্ষিত বিষয় খুলুন বা চিঠির খসড়া লিখুন',
  'More problems: payments, bands, complaints and more': 'আরও সমস্যা: পেমেন্ট, ব্যান্ড, অভিযোগ ও অন্যান্য',
  "Nothing submitted. Check the council's answer before changing payments.":
    'কিছু জমা দেওয়া হয়নি। পেমেন্ট বদলানোর আগে কাউন্সিলের উত্তর দেখুন।',
  'We chose these steps from your situation, household and council answers. They are suggestions, not a decision on your bill.':
    'আপনার পরিস্থিতি, বাড়ির বাসিন্দা ও কাউন্সিল সম্পর্কে উত্তর থেকে ধাপগুলি বেছে নেওয়া হয়েছে। এগুলি পরামর্শ, বিলের সিদ্ধান্ত নয়।',

  "What's happening?": 'কী ঘটছে?', 'Back': 'পিছনে', 'Start again': 'আবার শুরু করুন',
  'What to do next': 'এরপর কী করবেন', 'What they can do next': 'তাঁরা এরপর কী করতে পারেন',
  'Your Council Tax plan': 'আপনার কাউন্সিল ট্যাক্সের পরিকল্পনা', 'Their Council Tax plan': 'তাঁর কাউন্সিল ট্যাক্সের পরিকল্পনা',
  'I’m moving soon': 'আমি শিগগিরই বাড়ি বদলাব', 'I’m in the middle of moving': 'আমি এখন বাড়ি বদলাচ্ছি',
  'I’ve just moved': 'আমি সদ্য বাড়ি বদলেছি', 'I already live here': 'আমি আগে থেকেই এখানে থাকি',
  'Something has changed': 'কিছু পরিবর্তন হয়েছে', 'I can’t pay': 'আমি টাকা দিতে পারছি না',
  'I’m being chased': 'বকেয়া টাকা চেয়ে আমাকে নোটিশ দেওয়া হচ্ছে',
  'Someone has died': 'কেউ মারা গেছেন', 'Someone needs care': 'কারও যত্নের প্রয়োজন',
  'Someone died or needs care': 'কেউ মারা গেছেন অথবা কারও যত্নের প্রয়োজন',
  'Who lives there?': 'সেখানে কারা থাকেন?', 'Is money tight?': 'টাকার অসুবিধা হচ্ছে?',
  'Yes': 'হ্যাঁ', 'No': 'না', 'Not sure': 'নিশ্চিত নই', 'Continue': 'এগিয়ে যান',
  'One adult, not a full-time student': 'একজন প্রাপ্তবয়স্ক, পূর্ণকালীন শিক্ষার্থী নন',
  'Me and my children under 18': 'আমি ও আমার ১৮ বছরের কম বয়সী সন্তানরা',
  'Two or more adults, none full-time students': 'দুই বা বেশি প্রাপ্তবয়স্ক, কেউ পূর্ণকালীন শিক্ষার্থী নন',
  'All adults are full-time students': 'সব প্রাপ্তবয়স্কই পূর্ণকালীন শিক্ষার্থী',
  'Students and other adults': 'শিক্ষার্থী ও অন্য প্রাপ্তবয়স্করা',
  'Something else / not sure': 'অন্য পরিস্থিতি / নিশ্চিত নই',
  'None of these fit? Describe your household': 'কোনোটিই মেলে না? আপনার বাড়িতে কারা থাকেন লিখুন',
  "I'm helping someone else": 'আমি অন্য কাউকে সাহায্য করছি',
  'Court date or bailiffs? Get help now': 'আদালতের তারিখ বা বেলিফের নোটিশ? এখনই সাহায্য নিন',
  'Get your next steps. No account or bill needed.': 'এরপর কী করবেন জেনে নিন। কোনো অ্যাকাউন্ট বা বিল লাগবে না।',
  'Count people aged 18 or over. Choose “Not sure” if it is complicated.':
    '১৮ বছর বা তার বেশি বয়সীদের গুনুন। পরিস্থিতি জটিল হলে “নিশ্চিত নই” বেছে নিন।',
  'This helps us include Council Tax Reduction. It is not an eligibility decision.':
    'এতে কাউন্সিল ট্যাক্স কমানোর সহায়তার তথ্য দেখানো যায়। আপনি সহায়তা পাবেন কি না, এটি সেই সিদ্ধান্ত নয়।',
  'Which council?': 'কোন কাউন্সিল?', 'What is your postcode?': 'আপনার পোস্টকোড কী?',
  'Find my council': 'আমার কাউন্সিল খুঁজুন', 'I don’t know the postcode': 'পোস্টকোড জানি না',
  'Choose the council myself': 'আমি নিজে কাউন্সিল বেছে নেব',
  'Why these steps? Sources and limits': 'কেন এই ধাপগুলি? তথ্যের উৎস ও সীমাবদ্ধতা',
  'Save this plan or add a reminder': 'পরিকল্পনাটি রাখুন অথবা ক্যালেন্ডারে তারিখ যোগ করুন',
  'Keep these steps': 'এই ধাপগুলি সংরক্ষণ করুন', 'Remember a date': 'একটি তারিখ মনে রাখুন',
  'Download my plan (PDF)': 'ইংরেজি পরিকল্পনা ডাউনলোড করুন (PDF)',
  'Download English plan (PDF)': 'ইংরেজি পরিকল্পনা ডাউনলোড করুন (PDF)',
  'Add this date to my calendar (.ics)': 'এই তারিখ ক্যালেন্ডারে যোগ করুন (.ics)',
  'A date you want to remember (optional)': 'যে তারিখ মনে রাখতে চান (ইচ্ছাধীন)',
  'Run this check again later': 'পরে আবার এই প্রশ্নগুলি দেখুন',
  'Link to reopen the questions': 'প্রশ্নগুলি আবার খোলার লিংক',
  'Copy the check link': 'লিংক কপি করুন', 'Email myself the check link': 'লিংকটি নিজের ইমেইলে রাখুন',
  'Compare my bill': 'আমার বিল মিলিয়ে দেখুন', 'Calculate with my bill': 'আমার বিল দিয়ে হিসাব করুন',
  'Compare the bill when it arrives': 'বিল এলে মিলিয়ে দেখুন',
  'Compare the bill inside Councilo': 'Councilo-তে বিলের হিসাব মিলিয়ে দেখুন',
  'Prepare the move report': 'বাড়ি বদলের খবর দেওয়ার প্রস্তুতি নিন',
  'Report the move to Council Tax': 'কাউন্সিল ট্যাক্স বিভাগকে বাড়ি বদলের খবর দিন',
  'Report a move': 'বাড়ি বদলের খবর দিন', 'See how to report a move': 'কীভাবে খবর দেবেন দেখুন',
  'Tell the old council as well': 'পুরোনো কাউন্সিলকেও জানান', 'Find the old home’s council': 'পুরোনো বাড়ির কাউন্সিল খুঁজুন',
  'After reporting, check the new bill': 'জানানোর পরে নতুন বিল দেখুন',
  'Check a possible 25% discount': '২৫% ছাড় পাওয়ার সম্ভাবনা দেখুন',
  'Check a student exemption': 'শিক্ষার্থীদের করমুক্তির নিয়ম দেখুন',
  'Check the students’ position': 'শিক্ষার্থীদের জন্য কী নিয়ম প্রযোজ্য দেখুন',
  'Check student discount rules': 'শিক্ষার্থীদের ছাড়ের নিয়ম দেখুন',
  'Understand who can be asked to pay': 'কাউন্সিল কাকে টাকা দিতে বলতে পারে বুঝুন',
  'Check council liability guidance': 'কার টাকা দেওয়ার দায় তা নিয়ে কাউন্সিলের নির্দেশনা দেখুন',
  'Check discounts for this home': 'এই বাড়ির জন্য ছাড়ের তথ্য দেখুন', 'Check available discounts': 'ছাড়ের তথ্য দেখুন',
  'Check help for low income': 'কম আয়ের জন্য সহায়তার তথ্য দেখুন',
  'Check Council Tax Reduction': 'Council Tax Reduction-এর তথ্য দেখুন',
  'Ask about twelve payments': '১২ কিস্তিতে দেওয়ার বিষয়ে জিজ্ঞাসা করুন', 'See payment options': 'টাকা দেওয়ার বিকল্প দেখুন',
  'Report that the flatmate left': 'সহবাসী চলে যাওয়ার খবর দিন', 'Report the new household member': 'নতুন বাসিন্দার খবর দিন',
  'Report the student-status change': 'শিক্ষার্থীর অবস্থার পরিবর্তন জানান', 'Report what changed': 'কী বদলেছে জানান',
  'Tell the council about a change': 'কাউন্সিলকে পরিবর্তন জানান',
  'Check student change instructions': 'শিক্ষার্থীর পরিবর্তন জানানোর নির্দেশনা দেখুন',
  'Already receiving Council Tax Reduction?': 'ইতিমধ্যে Council Tax Reduction পাচ্ছেন?',
  'Check how to report an income change': 'আয় বদলানোর খবর কীভাবে দেবেন দেখুন',
  'Ask about extra help': 'অতিরিক্ত সহায়তা সম্পর্কে জিজ্ঞাসা করুন', 'See help with payments': 'টাকা দেওয়ার সহায়তা দেখুন',
  'Speak to a debt adviser': 'ঋণসংক্রান্ত পরামর্শদাতার সঙ্গে কথা বলুন',
  'Call National Debtline': 'National Debtline-এ ফোন করুন', 'Call Cruse Bereavement Support': 'Cruse Bereavement Support-এ ফোন করুন',
  'Contact the council about the reminder': 'রিমাইন্ডার নিয়ে কাউন্সিলের সঙ্গে যোগাযোগ করুন',
  'Contact the council about the final notice': 'চূড়ান্ত নোটিশ নিয়ে কাউন্সিলের সঙ্গে যোগাযোগ করুন',
  'Get advice about the summons': 'সমন সম্পর্কে পরামর্শ নিন', 'Get advice about enforcement': 'ঋণ আদায়ের ব্যবস্থা সম্পর্কে পরামর্শ নিন',
  'Get help identifying the notice': 'নোটিশের ধরন বুঝতে সাহায্য নিন',
  'Contact the council about the notice': 'নোটিশ নিয়ে কাউন্সিলের সঙ্গে যোগাযোগ করুন', 'Contact the council': 'কাউন্সিলের সঙ্গে যোগাযোগ করুন',
  'Keep the notice and any written agreement': 'নোটিশ ও লিখিত চুক্তি রাখুন',
  'Read recovery and notice guidance': 'বকেয়া আদায় ও নোটিশের নির্দেশনা পড়ুন',
  'Moved out before these charges?': 'এই সময়ের আগে বাড়ি ছেড়েছিলেন?', 'Prepare a post-move dispute': 'বাড়ি ছাড়ার পরের বিল নিয়ে আপত্তি প্রস্তুত করুন',
  'Tell the council about the death': 'মৃত্যুর খবর কাউন্সিলকে জানান', 'See how to report a death': 'মৃত্যুর খবর কীভাবে দেবেন দেখুন',
  'Talk to someone about the bereavement': 'শোকের সময় কারও সঙ্গে কথা বলুন',
  'Check the bill after the death': 'মৃত্যুর পরে বিলটি দেখুন', 'Check exemptions': 'করমুক্তির নিয়ম দেখুন',
  'Ask about the care-related change': 'যত্নসংক্রান্ত পরিবর্তন নিয়ে জিজ্ঞাসা করুন', 'Ask which reporting route fits': 'কোন পথে জানাবেন জিজ্ঞাসা করুন',
  'Contact the Council Tax team': 'কাউন্সিল ট্যাক্স বিভাগের সঙ্গে যোগাযোগ করুন',
  'Check care-related discounts and exemptions': 'যত্নসংক্রান্ত ছাড় ও করমুক্তির নিয়ম দেখুন',
  'Check discounts and exemptions': 'ছাড় ও করমুক্তির নিয়ম দেখুন',
  'Find the right council': 'সঠিক কাউন্সিল খুঁজুন', 'Find the council': 'কাউন্সিল খুঁজুন',
  'Check the council’s current guidance': 'কাউন্সিলের বর্তমান নির্দেশনা দেখুন', 'Open council website': 'কাউন্সিলের ওয়েবসাইট খুলুন'
};
Object.assign(words, {
  ["Forget this device"]:
    "এই ডিভাইস থেকে মুছুন",
  ["I have done this step"]:
    "আমি এই ধাপটি শেষ করেছি",
  ["Keep this case on this device"]:
    "এই ডিভাইসে বিষয়টি সংরক্ষণ করুন",
  ["Save my plan answers, dates and completed steps on this device until I choose Forget this device."]:
    "“এই ডিভাইস থেকে মুছুন” না বেছে নেওয়া পর্যন্ত পরিকল্পনার উত্তর, তারিখ ও শেষ করা ধাপগুলি এই ডিভাইসে রাখুন।",
  ["Optional. This can reveal your household or financial situation. Anyone using this browser could see " +
    "this plan. It is not encrypted or sent to a server. Names, addresses, bill figures, letters, documents " +
    "and typed descriptions are not saved. Avoid this on a shared device."]:
    "এটি ইচ্ছাধীন। এতে আপনার পরিবারের বা আর্থিক পরিস্থিতি জানা যেতে পারে। এই ব্রাউজার ব্যবহারকারী যে কেউ " +
    "পরিকল্পনাটি দেখতে পারেন। এটি এনক্রিপ্ট করা নয় এবং সার্ভারে পাঠানো হয় না। নাম, ঠিকানা, বিলের অঙ্ক, " +
    "চিঠি, নথি ও লিখে দেওয়া বর্ণনা রাখা হয় না। সবার ব্যবহারের ডিভাইসে এটি এড়িয়ে চলুন।",
  ["Download a PDF of the steps and links shown above. Your old address and typed description are not " +
    "included. Keep the file private."]:
    "উপরের ধাপ ও লিংকগুলি ইংরেজি PDF হিসেবে ডাউনলোড করুন। পুরোনো ঠিকানা ও লিখে দেওয়া বর্ণনা থাকবে না। ফাইলটি " +
    "ব্যক্তিগতভাবে রাখুন।",
  ["Open the downloaded file in your calendar and choose a reminder there. Councilo does not schedule " +
    "notifications or guess deadlines."]:
    "ডাউনলোড করা ফাইলটি ক্যালেন্ডারে খুলে সেখানে রিমাইন্ডার বেছে নিন। Councilo নোটিফিকেশন চালু করে না বা শেষ " +
    "তারিখ অনুমান করে না।",
  ["Your calendar provider may sync imported dates."]:
    "আপনার ক্যালেন্ডার পরিষেবা যোগ করা তারিখগুলি অন্য ডিভাইসেও সিঙ্ক করতে পারে।",
  ["This link remembers only the topic and council. It does not save your answers or this plan; download the " +
    "plan above to keep these steps."]:
    "এই লিংকে শুধু বিষয় ও কাউন্সিল থাকে। আপনার উত্তর বা পরিকল্পনা থাকে না; ধাপগুলি রাখতে উপরের পরিকল্পনাটি " +
    "ডাউনলোড করুন।",
  ["Your email app opens a draft. You choose whether to send it. Councilo sends nothing."]:
    "আপনার ইমেইল অ্যাপে একটি খসড়া খুলবে। পাঠাবেন কি না আপনি ঠিক করবেন। Councilo কিছু পাঠায় না।",
  ["Your saved plan is on this device. It is visible to anyone using this browser."]:
    "আপনার সংরক্ষিত পরিকল্পনা এই ডিভাইসে আছে। এই ব্রাউজার ব্যবহারকারী যে কেউ এটি দেখতে পারেন।",
  ["Saved on this device. Your ticks do not confirm anything was sent to a council."]:
    "এই ডিভাইসে রাখা হয়েছে। টিক দেওয়া মানে কাউন্সিলে কিছু পাঠানো হয়েছে বলে নিশ্চিত হওয়া নয়।",
  ["Could not save on this device. Keep this page open or download the PDF."]:
    "এই ডিভাইসে রাখা যায়নি। পাতাটি খোলা রাখুন অথবা PDF ডাউনলোড করুন।",
  ["Plan saved on this device until you choose Forget this device."]:
    "“এই ডিভাইস থেকে মুছুন” না বেছে নেওয়া পর্যন্ত পরিকল্পনাটি এখানে থাকবে।",
  ["Could not remove the saved copy. Clear this site’s browser data."]:
    "সংরক্ষিত কপিটি মোছা যায়নি। ব্রাউজারের সেটিংস থেকে এই সাইটের তথ্য মুছুন।",
  ["Saved copy removed. This open page still contains your current answers."]:
    "সংরক্ষিত কপি মোছা হয়েছে। খোলা পাতায় আপনার বর্তমান উত্তরগুলি এখনও আছে।",
  ["Saved copies removed. These answers remain only on this open page."]:
    "সংরক্ষিত কপিগুলি মোছা হয়েছে। উত্তরগুলি শুধু এই খোলা পাতায় আছে।",
  ["The saved copy was removed in another tab. This page will not save it again."]:
    "অন্য ট্যাব থেকে সংরক্ষিত কপিটি মোছা হয়েছে। এই পাতা সেটি আবার সংরক্ষণ করবে না।",
  ["Your plan answers survive a refresh in this tab for up to 24 hours. Start again clears them. Names, " +
    "letters and typed descriptions are not saved."]:
    "এই ট্যাবে রিফ্রেশ করলেও পরিকল্পনার উত্তর ২৪ ঘণ্টা পর্যন্ত থাকে। “আবার শুরু করুন” বেছে নিলে মুছে যায়। " +
    "নাম, চিঠি ও লিখে দেওয়া বর্ণনা রাখা হয় না।",
  ["When browser storage is available, plan answers stay in this tab for up to 24 hours, including after a " +
    "refresh. Start again clears them."]:
    "ব্রাউজারে তথ্য রাখা গেলে পরিকল্পনার উত্তর এই ট্যাবে ২৪ ঘণ্টা পর্যন্ত থাকে, রিফ্রেশের পরেও। “আবার শুরু " +
    "করুন” বেছে নিলে মুছে যায়।",
  ["This browser could not keep your answers through a refresh. Download your steps before leaving."]:
    "এই ব্রাউজার রিফ্রেশের জন্য উত্তর রাখতে পারেনি। বেরোনোর আগে ধাপগুলি ডাউনলোড করুন।",
  ["Answers cleared from this tab. Letter drafts are not saved automatically."]:
    "এই ট্যাবের উত্তরগুলি মোছা হয়েছে। চিঠির খসড়া নিজে থেকে সংরক্ষিত হয় না।",
  ["Checked guidance for Newham and Southwark. Elsewhere or unsure? We can point you to help."]:
    "Newham ও Southwark-এর নির্দেশনা যাচাই করা হয়েছে। অন্য কোথাও বা নিশ্চিত নন? সাহায্যের পথ দেখানো যাবে।",
  ["Return link copied. Answers are not included."]:
    "ফিরে আসার লিংক কপি হয়েছে। এতে আপনার উত্তর নেই।",
  ["Select and copy the return link above."]:
    "উপরের ফিরে আসার লিংকটি বেছে কপি করুন।",
  ["Plan download started. Keep this file private; it does not submit any request."]:
    "পরিকল্পনার ডাউনলোড শুরু হয়েছে। ফাইলটি ব্যক্তিগতভাবে রাখুন; এটি কোনো অনুরোধ জমা দেয় না।",
  ["Download started. Import it into your calendar; no reminder was scheduled by Councilo."]:
    "ডাউনলোড শুরু হয়েছে। এটি আপনার ক্যালেন্ডারে যোগ করুন; Councilo কোনো রিমাইন্ডার চালু করেনি।"
});
const details = {
  bill: 'আপনার বিলে লেখা ব্যান্ড, টাকার অঙ্ক ও তারিখ দিয়ে প্রকাশিত করের হারের সঙ্গে হিসাব মিলিয়ে দেখুন।',
  'first-bill': 'আগে বাড়ি বদলের খবর দিন। কাউন্সিলের অ্যাকাউন্ট বা বিল এলে শুরুর তারিখ, ঠিকানা ও ছাড় মিলিয়ে দেখুন।',
  register: 'বাড়ি বদলের তারিখ ও ভাড়ার চুক্তির তারিখ আলাদা রাখুন। কাউন্সিল কখন খবর গ্রহণ করে তা দেখুন।',
  'old-council': 'পুরোনো বাড়ি ছাড়ার খবর আলাদা করে দিন। শেষ বিল ও নিশ্চিতকরণ রাখুন; বাড়ি ছাড়লেই অ্যাকাউন্ট বন্ধ হয় না।',
  student: 'কোর্সের নিয়ম ও প্রমাণ গুরুত্বপূর্ণ। শিক্ষার্থী ও অন্য প্রাপ্তবয়স্ক একসঙ্গে থাকলে কাউন্সিল ট্যাক্স দিতে হতে পারে।',
  liability: 'সহবাসীদের ব্যক্তিগত চুক্তি কাউন্সিলের কাছে দায় ঠিক করে না। যৌথ দায় পুরো বিলের জন্য হতে পারে; শুধু ঘর ভাড়া নিলে নিয়ম আলাদা হতে পারে।',
  discounts: 'বাড়ির বাসিন্দাদের বিষয়ে নিশ্চিত না হলে অনুমান করবেন না। আগে তথ্য যাচাই করুন।',
  reduction: 'কম আয়ের জন্য Council Tax Reduction সাধারণ ছাড় থেকে আলাদা। আগে দেখুন ইতিমধ্যে কোনো দাবি করা আছে কি না।',
  instalments: 'কাউন্সিলকে নিশ্চিত করতে হবে আপনার জন্য কোন কিস্তির ব্যবস্থা পাওয়া যায়।',
  change: 'পরিবর্তনের সঠিক তারিখ ও ভাড়ার চুক্তি দেখুন। নিজেদের মধ্যে বিল ভাগ করলে কাউন্সিলের কাছে দায় বদলায় না।',
  'income-change': 'আগের দাবির নির্দেশনা মেনে আয় বদলানোর খবর দিন। সহায়তার অঙ্ক নিজে থেকেই বদলাবে ধরে নেবেন না।',
  hardship: 'অতিরিক্ত সহায়তার আলাদা নিয়ম আছে। জিজ্ঞাসা করলেই বিল বদলায় না।',
  'notice-guidance': 'নোটিশে ছাপা তারিখগুলি অনুসরণ করুন। লিখিত সম্মতি রাখুন; খসড়া বা উত্তর না পাওয়া অনুরোধে আদায় বন্ধ হয় না।',
  dispute: 'বিলের সময়কাল নিয়ে আপত্তি থাকলে কাউন্সিলকে দেখানোর জন্য তথ্য প্রস্তুত করুন।',
  'bereavement-support': 'Cruse শোকের সময় মানসিক সহায়তা দেয়, কাউন্সিল ট্যাক্সের পরামর্শ নয়। খোলার সময় দেখে নিন।',
  exemptions: 'এখন কার নামে বিল হবে এবং ছাড়, খালি এস্টেটের করমুক্তি বা জমা টাকা আছে কি না জিজ্ঞাসা করুন। ব্যক্তিগত দায় ধরে নেবেন না।',
  'care-contact': 'বাড়ির বাসিন্দা বা ব্যবহার বদলেছে কি না জানান। সংবেদনশীল প্রমাণ শুধু কাউন্সিলের সরকারি পদ্ধতিতে দিন।',
  'care-discounts': 'যত্ন বাড়িতে হচ্ছে, নাকি ব্যক্তি যত্নকেন্দ্রে গেছেন এবং বাড়িতে কে আছেন তা জানান। ছাড়ের সিদ্ধান্ত কাউন্সিল নেবে।',
  'find-council': 'এখানে শুধু Newham ও Southwark-এর স্থানীয় নির্দেশনা যাচাই করা হয়েছে।',
  'check-source': 'এই পরিকল্পনার ওপর নির্ভর করার আগে কাউন্সিলের বর্তমান অবস্থান জেনে নিন।'
};
const stages = {
  reminder: 'রিমাইন্ডার মানে একটি কিস্তি দেরি হয়েছে। নোটিশের অঙ্ক ও তারিখ দেখুন; বকেয়া মেটাতে না পারলে কাউন্সিলকে জানান।',
  final: 'চূড়ান্ত নোটিশে শুধু মিস হওয়া কিস্তি নয়, বছরের বাকি পুরো বিল চাইতে পারে। দ্রুত টাকা দেওয়ার বিকল্প নিয়ে কথা বলুন।',
  summons: 'সমন একটি আদালতের শুনানি নিয়ে, যেখানে কাউন্সিল ঋণ আদায়ের liability order চাইবে। শুনানির তারিখ নিয়ে পরামর্শ নিন।',
  enforcement: 'এনফোর্সমেন্ট নোটিশ মানে একজন এজেন্ট ঋণ আদায় করছেন। ফি ও বাড়িতে আসার ব্যবস্থা হতে পারে। নোটিশ নিয়ে পরামর্শ নিন।',
  unknown: 'নোটিশের শিরোনাম, প্রেরক ও তারিখ দেখুন। পরামর্শদাতাকে ধরন বুঝতে বলুন; শুধু সাধারণ রিমাইন্ডার ধরে নেবেন না।'
};
export const BENGALI_TRANSLATION_NOTE = 'বাংলা সহায়ক অনুবাদ; পেশাদার ভাষা-পর্যালোচনা হয়নি। সরকারি উৎস ও কিছু বিস্তারিত ইংরেজিতে থাকবে। ' +
  'জরুরি নোটিশ বুঝতে অসুবিধা হলে পরামর্শদাতা বা কাউন্সিলের কাছে দোভাষী চান। PDF ইংরেজিতে ডাউনলোড হবে।';
export function residentText(text, language = 'en') {
  return language === 'bn' ? words[text] || text : text;
}
export function residentMomentLabel(moment, careKind = '', language = 'en') {
  const label = moment === 'death-care' && careKind === 'bereavement' ? 'Someone has died'
    : moment === 'death-care' && careKind === 'care' ? 'Someone needs care' : MOMENTS.find(item => item.id === moment)?.label || '';
  return residentText(label, language);
}
export function residentPlanContext(councilName, moment, careKind, helper, language = 'en') {
  if (!councilName) return language === 'bn'
    ? 'আগে বাড়ির কাউন্সিল খুঁজুন অথবা পরামর্শদাতার সঙ্গে কথা বলুন। এখনও কোনো কাউন্সিল মেলানো হয়নি।'
    : 'First find the council for the property, or speak to an adviser. We have not matched a council yet.';
  const label = residentMomentLabel(moment, careKind, language);
  if (language === 'bn') return `${councilName} · ${helper ? 'যাঁকে সাহায্য করছেন তাঁর পরিস্থিতি: ' : ''}${label}। ` +
    '১ নম্বর ধাপ থেকে শুরু করুন; প্রতিটি বোতাম লেখা পরিষেবাটি খুলবে।';
  return `${councilName} · ${label}. Start with step 1; each button opens the named service.`;
}
export function translateResidentPlan(plan, language = 'en') {
  if (language !== 'bn') return plan;
  const fallback = text => residentText(text, 'bn') === text ? `ইংরেজি মূল নির্দেশনা: ${text}` : residentText(text, 'bn');
  return {...plan, lang:'bn', translationNote:BENGALI_TRANSLATION_NOTE, title:residentText(plan.title,'bn'),
    related:(plan.related || []).map(item => ({...item, title:fallback(item.title), detail:fallback(item.detail),
      action:{...item.action,label:fallback(item.action.label)}})),
    steps:plan.steps.map(item => {
      if (item.translationPending) return {...item, title:fallback(item.title), detail:fallback(item.detail),
        action:{...item.action, label:fallback(item.action.label)}};
      let detail = details[item.id];
      if (item.id === 'advice') detail = plan.moment === 'chased' && plan.current ? stages[plan.chaseStage || 'unknown']
        : 'নোটিশ ও তারিখগুলি হাতের কাছে রাখুন। National Debtline-এর খোলার সময় দেখে ফোন করুন।';
      if (item.id === 'contact') detail = ['reminder','final'].includes(plan.chaseStage) ? stages[plan.chaseStage]
        : plan.chaseStage === 'summons' ? 'শুনানির আগে বকেয়া, খরচ ও বিতর্কিত অঙ্কের ব্যাখ্যা চান। জিজ্ঞাসা করলেই শুনানি বাতিল হয় না।'
          : plan.chaseStage === 'enforcement'
            ? 'কাউন্সিলের সরকারি তথ্য দিয়ে এজেন্ট যাচাই করুন। টাকা দেওয়া ও সহায়তা নিয়ে জিজ্ঞাসা করুন; স্থগিত হয়েছে ধরে নেবেন না।'
            : details['notice-guidance'];
      if (item.id === 'old-council' && item.detail.startsWith('The same council'))
        detail = 'একই কাউন্সিলকে দুই ঠিকানার খবর দিতে হবে। বাড়ি বদলের রিপোর্টে পুরোনো বাড়ির তথ্য দিন এবং নিশ্চিতকরণ রাখুন।';
      if (item.id === 'report-death') detail = plan.council === 'southwark'
        ? 'Southwark-এ একই বাড়িতে মৃত্যু ও খালি বাড়ির জন্য আলাদা পথ আছে। বাড়ির পরিস্থিতি অনুযায়ী পথ বেছে নিন।'
        : 'Tell Us Once ব্যবহার করুন এবং Newham-কে বলুন বাড়িতে এখন কে থাকেন তা দেখতে। মৃত্যু হলেই অ্যাকাউন্ট বন্ধ হয় না।';
      if (item.id === 'discount') {
        const amount = item.detail.match(/£[\d,]+/), year = item.detail.match(/20\d{2}\/\d{2}/);
        detail = amount && year ? `আনুমানিক ${amount[0]}/বছর, ${plan.council === 'newham' ? 'Newham' : 'Southwark'} Band D (${year[0]})। ` +
          'যোগ্য হলে এবং ছাড়টি আগে থেকে না থাকলে। ১৮ বছরের কম বয়সী শিশুরা প্রাপ্তবয়স্ক হিসেবে গণ্য হয় না।'
          : '১৮ বছরের কম বয়সী শিশুরা প্রাপ্তবয়স্ক হিসেবে গণ্য হয় না। অন্য কে থাকেন তা দেখুন; ছাড়ের সিদ্ধান্ত কাউন্সিল নেবে।';
      }
      let title = residentText(item.title,'bn'), label = residentText(item.action.label,'bn');
      for (const council of ['Newham','Southwark']) {
        if (item.title === `Tell ${council} about the old home`) title = `পুরোনো বাড়ির বিষয়ে ${council}-কে জানান`;
        if (item.action.label === `Report leaving the ${council} home`) label = `${council}-এর বাড়ি ছাড়ার খবর দিন`;
      }
      return {...item, title:title === item.title ? fallback(item.title) : title,
        detail:detail || fallback(item.detail), action:{...item.action,label:label === item.action.label ? fallback(label) : label}};
    }),
    context:(plan.context || []).map(line => {
      const date = line.match(/20\d{2}-\d{2}-\d{2}/)?.[0];
      if (date && line.startsWith('Moving date')) return `আপনার দেওয়া বাড়ি বদলের তারিখ: ${date}। এটি দায় বা কাউন্সিলকে জানানো হয়েছে বলে নিশ্চিত করে না।`;
      if (date && line.startsWith('Notice date')) return `আপনার দেওয়া নোটিশের তারিখ: ${date}। মূল নোটিশ দেখুন; এখানে কোনো শেষ তারিখ হিসাব করা হয়নি।`;
      return fallback(line);
    }),
    caveats:(plan.caveats || []).map(fallback), sources:(plan.sources || []).map(item => ({...item,
      label:`সরকারি বা পরামর্শের উৎস (ইংরেজি): ${item.label || item.title || item.url}`}))};
}
