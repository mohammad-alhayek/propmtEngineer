// Arabic renderings of the fixed English messages produced by the local backend and the browser
// storage layer. Anything not listed falls back to the Arabic message for its error code, so an
// unknown message is never shown as untranslated English and never guessed.
const field: Record<string, string> = {
  name: 'الاسم',
  'File name': 'اسم الملف',
  'Project name': 'اسم المشروع',
  content: 'المحتوى',
  Content: 'المحتوى',
  Instructions: 'التعليمات',
  Memory: 'الذاكرة',
  Knowledge: 'ملف المعرفة',
  'Knowledge file': 'ملف المعرفة',
  task: 'المهمة',
  report: 'التقرير',
  note: 'الملاحظة',
  prompt: 'الأمر',
  userPrompt: 'أمر المستخدم',
  systemPrompt: 'أمر النظام',
  promptA: 'الأمر A',
  promptB: 'الأمر B',
  generationBudget: 'ميزانية التوليد',
  nonGenerationBudget: 'ميزانية الطلبات غير التوليدية',
  defaultMaxOutputTokens: 'الحد الافتراضي لرموز المخرجات',
  maxOutputTokens: 'الحد الأقصى لرموز المخرجات',
};
const f = (s: string) => field[s] ?? s;
const secret: Record<string, string> = {
  'a Google API key': 'مفتاح Google API',
  'an API key (sk-…)': 'مفتاح API (sk-…)',
  'a GitHub token': 'رمز GitHub',
  'a Slack token': 'رمز Slack',
  'an AWS access key': 'مفتاح وصول AWS',
  'a private key': 'مفتاحًا خاصًا',
  'a bearer token': 'رمز Bearer',
  'a key/secret assignment': 'إسناد مفتاح أو سر',
};

type Rule = [RegExp, (...g: string[]) => string];
export const AR_MESSAGES: Rule[] = [
  [/^No API key is set\.$/, () => 'لم يُضف مفتاح API.'],
  [/^apiKey has an invalid length or contains whitespace\/control characters\.$/, () => 'طول المفتاح غير صالح أو يحتوي على مسافات أو محارف تحكم.'],
  [/^(\S+) must be an integer in \[(\d+), (\d+)\]\.$/, (n, a, b) => `يجب أن تكون قيمة «${f(n!)}» عددًا صحيحًا من ${a} إلى ${b}.`],
  [/^(\S+) must be a non-empty string\.$/, (n) => `لا يمكن ترك «${f(n!)}» فارغًا.`],
  [/^(.+) must not be empty\.$/, (n) => `لا يمكن ترك «${f(n!)}» فارغًا.`],
  [/^(\S+) exceeds (\d+) characters\.$/, (n, max) => `يتجاوز «${f(n!)}» ${max} حرفًا.`],
  [/^(.+) is over the ([\d,]+) character limit\./, (n, max) => `يتجاوز «${f(n!)}» حد ${max} حرفًا. لم يُحفظ شيء ولم يُقتطع.`],
  [/^(.+) looks like it contains a secret \(key or token\)\./, (n) => `يبدو أن «${f(n!)}» يحتوي على سر (مفتاح أو رمز). أزله قبل الإرسال.`],
  [/^(.+) looks like it contains (.+?)\. Secrets must not be stored/, (n, hit) => `يبدو أن «${f(n!)}» يحتوي على ${secret[hit!] ?? 'سر'}. يُمنع تخزين الأسرار في المشروع. أزله وأعد المحاولة. (هذا الفحص تقريبي.)`],
  [/^(.+) must be 1-(\d+) characters on one line\.$/, (n, max) => `يجب أن يكون «${f(n!)}» من 1 إلى ${max} حرفًا في سطر واحد.`],
  [/^Daily (non-generation|generation) budget \((\d+)\) reached\.$/, (k, n) => `استُنفدت ميزانية الطلبات ${k === 'generation' ? 'التوليدية' : 'غير التوليدية'} اليومية (${n}). هذا حدّ محلي تضبطه من «إعدادات API».`],
  [/^The usage file was corrupt and has been backed up\./, () => 'كان ملف الاستخدام تالفًا وأُخذت منه نسخة احتياطية. طلبات الذكاء الاصطناعي محجوبة حتى تعيد ضبط التتبّع.'],
  [/^Usage tracking could not be reset\./, () => 'تعذّرت إعادة ضبط تتبّع الاستخدام. تحقق من صلاحيات المجلد server/data.'],
  [/^Usage tracking (is unreliable|could not be saved)\./, () => 'تعذّر الاعتماد على تتبّع الاستخدام. طلبات الذكاء الاصطناعي محجوبة حتى تعيد ضبطه.'],
  [/^Earlier provider requests have not confirmed completion\./, () => 'طلبات سابقة إلى المزوّد لم يتأكد اكتمالها. انتظر قبل إرسال طلب آخر.'],
  [/^This request is already running\.$/, () => 'هذا الطلب قيد التنفيذ بالفعل.'],
  [/^Another generation or analysis is already running\.$/, () => 'هناك توليد أو تحليل آخر قيد التنفيذ.'],
  [/^A connection test is already running\.$/, () => 'هناك اختبار اتصال قيد التنفيذ.'],
  [/^The request could not be started\.$/, () => 'تعذّر بدء الطلب.'],
  [/^No answer within (\d+) s\./, (s) => `لم يصل رد خلال ${s} ثانية. قد يظل الطلب قيد المعالجة لدى المزوّد ويُحتسب من ميزانيتك.`],
  [/^Set the project instructions before generating prompts\.$/, () => 'أضف تعليمات المشروع قبل توليد الأوامر.'],
  [/^The mandatory context \(instructions, memory and task\) does not fit/, () => 'السياق الإلزامي (التعليمات والذاكرة والمهمة) لا يتسع ضمن الميزانية. لا تُحذف التعليمات الإلزامية أبدًا. اختصرها أو ارفع ميزانية المشروع. لم يُرسل أي طلب.'],
  [/^Some selected knowledge files do not fit the context budget\./, () => 'بعض ملفات المعرفة المحددة لا تتسع ضمن ميزانية السياق. راجع المعاينة ووافق على الاستثناءات، أو ارفع الميزانية. لم يُرسل أي طلب.'],
  [/^The project content changed after you reviewed the context\./, () => 'تغيّر محتوى المشروع بعد مراجعتك للسياق. راجع المعاينة الجديدة ووافق مجددًا. لم يُرسل أي طلب.'],
  [/^The project memory changed since you loaded it\./, () => 'تغيّرت ذاكرة المشروع منذ تحميلها. أعد تحميلها وحاول مجددًا. لم يُرسل أي طلب.'],
  [/^The project memory changed since you started\./, () => 'تغيّرت ذاكرة المشروع منذ أن بدأت. لم يُحفظ شيء. راجع أحدث ذاكرة وحاول مجددًا.'],
  [/^This project was changed elsewhere\./, () => 'تغيّر هذا المشروع في مكان آخر. أعد تحميله وحاول مجددًا.'],
  [/^The instructions were changed elsewhere\./, () => 'تغيّرت التعليمات في مكان آخر. أعد تحميلها وراجعها قبل الحفظ.'],
  [/^This file was changed elsewhere\./, () => 'تغيّر هذا الملف في مكان آخر. أعد تحميله وراجعه قبل الحفظ.'],
  [/^This project has reached its 5 MB storage limit\./, () => 'بلغ هذا المشروع حد التخزين (5 ميغابايت). لم يُحفظ شيء. احذف ملفات أو مدخلات من السجل أولًا.'],
  [/^The limit of (\d+) projects is reached\./, (n) => `بلغت الحد الأقصى للمشاريع (${n}). احذف مشروعًا أولًا.`],
  [/^A project can hold (\d+) knowledge files\./, (n) => `يتسع المشروع لـ ${n} ملف معرفة. احذف ملفًا أولًا.`],
  [/^Project history is full/, () => 'سجل المشروع ممتلئ. احذف مدخلات لم تعد تحتاجها قبل توليد المزيد.'],
  [/^Context budget must be an integer from (\d+) to (\d+)/, (a, b) => `يجب أن تكون ميزانية السياق عددًا صحيحًا من ${a} إلى ${b} رمزًا تقديريًا.`],
  [/^A selected knowledge file does not exist in this project\.$/, () => 'أحد ملفات المعرفة المحددة غير موجود في هذا المشروع.'],
  [/^A stored project file could not be read\./, () => 'تعذّرت قراءة أحد ملفات المشروع المخزّنة. لم يُغيَّر. المشاريع الأخرى غير متأثرة.'],
  [/^The project was deleted while the prompt was being generated/, () => 'حُذف المشروع أثناء توليد الأمر، فلم يُحفظ في السجل.'],
  [/^The prompt could not be saved to project history\./, () => 'تعذّر حفظ الأمر في سجل المشروع. انسخه الآن.'],
  [/^The response hit the output limit and was cut off\./, () => 'بلغ الرد حد المخرجات فاقتُطع. لم يُحفظ شيء ولم يُخمَّن. احتُسب الطلب من ميزانيتك.'],
  [/^The response (did not match the required structure|could not be read)/, () => 'لم يطابق الرد البنية المطلوبة. لم يُحفظ شيء ولم يُصلَح أو يُخمَّن. احتُسب الطلب من ميزانيتك.'],

  // Browser storage (Library and saved prompts)
  [/^Enter a title\.$/, () => 'أدخل عنوانًا.'],
  [/^The prompt is empty\.$/, () => 'الأمر فارغ.'],
  [/^(The Library|Saved prompts) in this browser could not be read/, () => 'تعذّرت قراءة البيانات المحفوظة في هذا المتصفح، فلم يتغير شيء.'],
  [/^(The Library is full|Browser storage is full)/, () => 'تخزين المتصفح ممتلئ (نحو 3 ميغابايت). لم يُحفظ شيء؛ احذف بعض الأوامر لتوفير مساحة.'],
  [/^The browser refused to store this\./, () => 'رفض المتصفح تخزين هذا. لم يُحفظ شيء.'],
  [/^That prompt no longer exists\.$/, () => 'لم يعد هذا الأمر موجودًا.'],

  // Local output checks
  [/^contains “(.*)”$/, (v) => `يحتوي على «${v}»`],
  [/^does not contain “(.*)”$/, (v) => `لا يحتوي على «${v}»`],
  [/^at most (\d+) characters$/, (n) => `لا يتجاوز ${n} حرفًا`],
  [/^is valid JSON$/, () => 'JSON صالح'],
];

AR_MESSAGES.push([/^The text looks like it contains a secret \(key or token\)\. Remove it before saving\./, () => 'يبدو أن النص يحتوي على سر (مفتاح أو رمز). أزله قبل الحفظ. لم يُحفظ شيء.']);

export function translateAr(message: string): string | null {
  for (const [re, render] of AR_MESSAGES) {
    const m = re.exec(message);
    if (m) return render(...m.slice(1));
  }
  return null;
}
