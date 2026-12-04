import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from content_schema import normalize_content, ROOT_KEYS

class ContentSchemaTests(unittest.TestCase):
    def test_alias_normalization_is_idempotent_and_preserves_unknown_fields(self):
        source = {key: ([] if key not in ('site','location','commentSettings') else {}) for key in ROOT_KEYS}
        source['site'] = {'Copyright':'2027 Example', 'custom':'preserved'}
        source['events'] = [{'eventname':'Trip','imgurl':'0'}]
        source['photos'] = [{'album_id':'a1','coords':[1,2]}]
        source['messages'] = [{'timestamp':1700000000}]
        normalized = normalize_content(source)
        self.assertEqual(normalized['site']['copyright'], '2027 Example')
        self.assertNotIn('Copyright', normalized['site'])
        self.assertEqual(normalized['site']['custom'], 'preserved')
        self.assertEqual(normalized['events'][0], {'city':'','location':'','coords':[None, None],'eventname':'Trip','name':'Trip','imgurl':[]})
        self.assertEqual(normalized['photos'][0]['album_code'], 'a1')
        self.assertEqual((normalized['photos'][0]['photo_lng'], normalized['photos'][0]['photo_lat']), (1,2))
        self.assertTrue(normalized['messages'][0]['timeStr'])
        self.assertEqual(normalize_content(normalized), normalized)

if __name__ == '__main__':
    unittest.main()
