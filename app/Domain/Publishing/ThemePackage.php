<?php
declare(strict_types=1);

namespace App\Domain\Publishing;

/** Deployment-owned source package. No uploads, remote fetch, or mutable paths in a release. */
final class ThemePackage
{
    public static function load(string $approvedRoot): array
    {
        if (is_link($approvedRoot) || !is_dir($approvedRoot)) self::fail('Invalid approved theme root.');
        $root = realpath($approvedRoot);
        $raw = self::read($root, 'manifest.json');
        $manifest = self::decode($raw);
        if (!array_key_exists('content_types',$manifest)) self::fail('New theme packages must explicitly declare content types.');
        if (!is_array($manifest['sha256'] ?? null) || count($manifest['sha256']) > 64) self::fail('Invalid asset declarations.');
        $files = [];
        foreach ($manifest['sha256'] as $path => $digest) {
            self::filePath($path);
            $files[$path] = self::read($root, $path);
        }
        ksort($files);
        $theme = ['manifest'=>$manifest,'theme_json'=>$files['theme.json']??'', 'files'=>$files,
            'digest'=>self::digest($manifest, $files),'overrides'=>[]];
        return self::validate($theme);
    }

    public static function digest(array $manifest, array $files): string
    {
        // Canonical associative key order; preserve list order and literal source bytes.
        return hash('sha256', json_encode(self::ordered([$manifest,$files]), JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR));
    }

    private static function ordered(array $input): array
    {
        if (!array_is_list($input)) ksort($input);
        foreach ($input as &$value) if (is_array($value)) $value=self::ordered($value);
        return $input;
    }

    public static function validate(array $theme): array
    {
        self::keys($theme,['manifest','theme_json','files','digest','overrides']);
        foreach (['manifest','files','overrides'] as $key) if (!is_array($theme[$key]??null)) self::fail('Invalid frozen theme.');
        $m=$theme['manifest']; $files=$theme['files'];
        self::keys($m,['manifest_version','id','version','kern_contract_version','assets','templates','parts','role_defaults','content_type_defaults','sha256','content_types']);
        self::id($m['id']??null);
        if (($m['manifest_version']??null)!==1 || ($m['kern_contract_version']??null)!==1
            || !is_string($m['version']??null) || !preg_match('/\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z/D',$m['version'])) self::fail('Unsupported theme version.');
        if (!is_array($m['assets']??null)||count($m['assets'])!==2||($m['assets']['theme_json']??null)!=='theme.json'||($m['assets']['stylesheet']??null)!=='theme.css') self::fail('Only trusted stylesheet and theme.json assets are enabled in B1.');
        if (!is_array($m['sha256']??null)||count($files)>64||count($files)!==count($m['sha256'])) self::fail('Invalid declared source files.');
        $total=0;
        foreach ($files as $path=>$bytes) {
            self::filePath($path);
            if (!is_string($bytes)||strlen($bytes)>131072||!preg_match('//u',$bytes)||str_contains($bytes,"\0")
                ||hash('sha256',$bytes)!==($m['sha256'][$path]??null)) self::fail('Invalid source bytes or digest.');
            $total+=strlen($bytes);
        }
        if ($total>1024*1024 || !isset($files['theme.json'],$files['theme.css']) || ($theme['theme_json']??null)!==$files['theme.json']
            || ($theme['digest']??null)!==self::digest($m,$files)) self::fail('Frozen theme digest or size mismatch.');
        self::tokens(self::decode($files['theme.json']));
        $types=array_column(self::contentTypes($theme),'type');
        $entries=[]; $used=['theme.json'=>true,'theme.css'=>true];
        foreach (['templates'=>'template','parts'=>'part'] as $collection=>$kind) {
            if (!is_array($m[$collection]??null)||!array_is_list($m[$collection])||count($m[$collection])<1||count($m[$collection])>30) self::fail('Invalid layout declaration.');
            foreach ($m[$collection] as $entry) {
                if (!is_array($entry)) self::fail('Malformed layout.');
                self::keys($entry,$kind==='template'?['id','file','roles','compatible_types','admin_editable']:['id','file','region','admin_editable']);
                self::id($entry['id']??null);
                $key=$kind.':'.$entry['id']; $path=$entry['file']??null;
                if (!is_string($path)||!preg_match('~\A'.$collection.'/[a-z0-9-]+\.html\z~D',$path)
                    ||isset($entries[$key])||isset($used[$path])||!isset($files[$path])||!is_bool($entry['admin_editable']??null)) self::fail('Duplicate or invalid layout declaration.');
                if ($kind==='template') {
                    self::choices($entry['roles']??null,['home','detail','archive','not_found']);
                    self::choices($entry['compatible_types']??null,$types);
                } else {
                    if (!in_array($entry['region']??null,['header','footer','fragment'],true)) self::fail('Invalid part region.');
                    if ($entry['region']!=='fragment' && $entry['id']!==$entry['region']) self::fail('Semantic region requires stable matching ID.');
                }
                $entries[$key]=$entry; $used[$path]=true;
            }
        }
        if (count($used)!==count($files)||!isset($entries['part:header'],$entries['part:footer'])) self::fail('Undeclared files or required part missing.');
        foreach (['role_defaults'=>['home','detail','archive','not_found'],'content_type_defaults'=>$types] as $map=>$keys) {
            if (!is_array($m[$map]??null)||count($m[$map])!==count($keys)) self::fail('Incomplete layout defaults.');
            foreach ($keys as $key) {
                $id=$m[$map][$key]??null; self::id($id);
                $entry=$entries['template:'.$id]??null;
                if (!$entry || ($map==='role_defaults'?!in_array($key,$entry['roles'],true):(!in_array($key,$entry['compatible_types'],true)||!in_array('detail',$entry['roles'],true)))) self::fail('Incompatible default layout.');
                if ($map==='role_defaults' && $key!=='detail' && !in_array('page',$entry['compatible_types'],true)) self::fail('Required role must support page.');
            }
        }
        if (count($theme['overrides'])>60) self::fail('Too many overrides.');
        $overrideBytes=0;
        foreach ($theme['overrides'] as $key=>$o) {
            if (!is_array($o)||!isset($entries[$key])||!$entries[$key]['admin_editable']) self::fail('Unknown or noneditable override.');
            self::keys($o,['revision_id','mode','base_theme_version','base_source_sha256','body','contract_version']);
            if (!is_string($o['revision_id']??null)) self::fail('Missing immutable override ID.');
            SiteRoutePolicy::identifier($o['revision_id']);
            if (!in_array($o['mode']??null,['override','default'],true) || ($o['contract_version']??null)!==1
                || !is_string($o['base_theme_version']??null)||!preg_match('/\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z/D',$o['base_theme_version'])
                ||!is_string($o['base_source_sha256']??null)||!preg_match('/\A[a-f0-9]{64}\z/D',$o['base_source_sha256'])
                ||!is_string($o['body']??null)||strlen($o['body'])>131072) self::fail('Invalid immutable override.');
            $overrideBytes+=strlen($o['body']);
            if ($overrideBytes>1024*1024) self::fail('Aggregate override size limit.');
            $source=$files[$entries[$key]['file']];
            if ($o['mode']==='default' && ($o['base_theme_version']!==$m['version']||$o['base_source_sha256']!==hash('sha256',$source)||$o['body']!==$source)) self::fail('Reset must explicitly select current approved default.');
            if ($o['base_theme_version']===$m['version'] && $o['base_source_sha256']!==hash('sha256',$source)) self::fail('Override base source digest mismatch.');
        }
        return $theme;
    }

    /** Fixed generic core. Optional developer types are declared only by the approved package. */
    public static function coreContentTypes(): array
    {
        return [
            ['type'=>'page','label'=>'Page','plural_label'=>'Pages','path_prefix'=>'/','fields'=>[]],
            ['type'=>'article','label'=>'Article','plural_label'=>'Articles','path_prefix'=>'/news','fields'=>[
                ['name'=>'summary','type'=>'string','required'=>true,'max_length'=>500],
                ['name'=>'published_on','type'=>'date','required'=>true],
            ]],
        ];
    }

    /** Compatibility adapter for retained pre-registry snapshots ONLY, never new source imports. */
    public static function legacyContentTypes(): array
    {
        $core=self::coreContentTypes();
        return [$core[0],
            ['type'=>'service','label'=>'Service','plural_label'=>'Services','path_prefix'=>'/services','fields'=>[['name'=>'summary','type'=>'string','required'=>true,'max_length'=>500]]],
            ['type'=>'staff','label'=>'Staff member','plural_label'=>'Staff','path_prefix'=>'/staff','fields'=>[['name'=>'role','type'=>'string','required'=>true,'max_length'=>160]]],
            $core[1],
        ];
    }

    /** Validated descriptor list from immutable manifest; no runtime code registration. */
    public static function contentTypes(array $theme): array
    {
        $m=$theme['manifest']??null;
        if (!is_array($m)) self::fail('Missing content type registry.');
        if (!array_key_exists('content_types',$m)) return self::legacyContentTypes();
        $types=$m['content_types'];
        if (!is_array($types)||!array_is_list($types)||count($types)<2||count($types)>32) self::fail('Invalid content type registry.');
        $byType=[];
        foreach ($types as $type) {
            if (!is_array($type)) self::fail('Invalid content type descriptor.');
            self::keys($type,['type','label','plural_label','path_prefix','fields']);
            $id=$type['type']??null;
            if (!is_string($id)||!preg_match('/\A[a-z][a-z0-9-]{0,31}\z/D',$id)||isset($byType[$id])) self::fail('Duplicate or invalid content type ID.');
            foreach (['label','plural_label'] as $label) {
                if (!is_string($type[$label]??null)) self::fail('Missing content type label.');
                SiteRoutePolicy::text($type[$label],100);
            }
            if (!is_string($type['path_prefix']??null)) self::fail('Missing content route prefix.');
            SiteRoutePolicy::path($type['path_prefix']);
            if (!is_array($type['fields']??null)||!array_is_list($type['fields'])||count($type['fields'])>16) self::fail('Invalid content field schema.');
            $seen=[];
            foreach ($type['fields'] as $field) {
                if (!is_array($field)) self::fail('Invalid field descriptor.');
                self::keys($field,['name','type','required','max_length']);
                $name=$field['name']??null;
                if (!is_string($name)||!preg_match('/\A[a-z][a-z0-9_]{0,39}\z/D',$name)||isset($seen[$name])||in_array($name,['constructor','prototype','__proto__'],true)
                    ||!in_array($field['type']??null,['string','date'],true)||!is_bool($field['required']??null)) self::fail('Duplicate or unsupported content field.');
                $seen[$name]=true;
                if ($field['type']==='string') {
                    if (!is_int($field['max_length']??null)||$field['max_length']<1||$field['max_length']>2000) self::fail('Invalid field length.');
                } elseif (array_key_exists('max_length',$field)) self::fail('Date field must not declare string length.');
            }
            $byType[$id]=$type;
        }
        foreach (self::coreContentTypes() as $core) {
            if (!isset($byType[$core['type']])||self::ordered($byType[$core['type']])!==self::ordered($core)) self::fail('The page and article core content schemas must remain stable.');
        }
        return $types;
    }

    public static function validateFields(array $theme,string $type,array $values): array
    {
        $types=array_column(self::contentTypes($theme),null,'type');
        if (!isset($types[$type])) self::fail('Content type is not registered in the selected theme.');
        $fields=array_column($types[$type]['fields'],null,'name');
        foreach ($values as $k=>$v) if (!isset($fields[$k])) self::fail('Unknown field in selected content schema.');
        foreach ($fields as $name=>$definition) {
            if (!array_key_exists($name,$values)) {
                if ($definition['required']) self::fail('Required field missing from selected content.');
                continue;
            }
            $value=$values[$name];
            if (!is_string($value)||trim($value)===''||!preg_match('//u',$value)||preg_match('/[\x00-\x1F\x7F]/',$value)) self::fail('Invalid content field value.');
            if ($definition['type']==='date') {
                if (!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$value)||!checkdate((int)substr($value,5,2),(int)substr($value,8,2),(int)substr($value,0,4))) self::fail('Invalid date field.');
            } elseif (mb_strlen($value,'UTF-8')>$definition['max_length']) self::fail('Content field exceeds declared length.');
        }
        ksort($values);
        return $values;
    }

    public static function entries(array $theme): array
    {
        $result=[];
        foreach (['templates'=>'template','parts'=>'part'] as $collection=>$kind)
            foreach ($theme['manifest'][$collection] as $entry) {
                $key=$kind.':'.$entry['id']; $source=$theme['files'][$entry['file']]; $o=$theme['overrides'][$key]??null;
                $result[$key]=$entry+['source_sha256'=>hash('sha256',$source),'body'=>$o['body']??$source,
                    'revision_id'=>$o['revision_id']??null,'mode'=>$o['mode']??'source'];
            }
        return $result;
    }

    public static function stylesheet(array $theme): string
    {
        $theme=self::validate($theme);
        $tokens=self::tokens(self::decode($theme['theme_json']));
        return $theme['files']['theme.css']."\n.kern-content {\n".implode("\n",array_map(fn($k,$v)=>"  --kern-".$k.":".$v.";",array_keys($tokens),$tokens))."\n}\n";
    }

    /** Authenticated editor uses exact names/values of the immutable theme presets. */
    public static function editorTokens(array $theme): array
    {
        $theme=self::validate($theme);
        $settings=self::decode($theme['theme_json'])['settings'];
        return ['version'=>1,'palette'=>$settings['color']['palette'],'spacing'=>$settings['spacing']['spacingSizes']];
    }

    /** Deliberate theme.json subset: existing shared token names; validate before CSS generation. */
    private static function tokens(array $data): array
    {
        self::keys($data,['version','settings']);
        $s=$data['settings']??null;
        if (($data['version']??null)!==3||!is_array($s)) self::fail('Unsupported theme.json.');
        self::keys($s,['color','layout','typography','spacing']);
        foreach (['color'=>'palette','layout'=>'contentSize','typography'=>'fontFamilies','spacing'=>'spacingSizes'] as $group=>$key) {
            if (!is_array($s[$group]??null)) self::fail('Missing token group.');
            self::keys($s[$group],[$key]);
        }
        $palette=$s['color']['palette']??null; $families=$s['typography']['fontFamilies']??null; $sizes=$s['spacing']['spacingSizes']??null;
        $width=$s['layout']['contentSize']??null;
        if (!is_string($width)||!preg_match('/\A([2-7][0-9]|80)rem\z/D',$width)) self::fail('Unsupported content width.');
        $result=['content-max'=>$width];
        foreach ([[$palette,['text','background'],'color','color-','/\A#[a-fA-F0-9]{6}\z/D'],[$families,['body'],'fontFamily','font-','/\A(?:system-ui, sans-serif|Georgia, serif|Arial, sans-serif)\z/D'],[$sizes,['1','2','3','4'],'size','space-','/\A(?:0\.[0-9]{1,2}|[1-4](?:\.[0-9]{1,2})?|0)rem\z/D']] as [$rows,$slugs,$valueKey,$prefix,$pattern]) {
            if (!is_array($rows)||!array_is_list($rows)||count($rows)!==count($slugs)) self::fail('Invalid token list.');
            foreach ($rows as $r) {
                if (!is_array($r)) self::fail('Invalid token.');
                self::keys($r,['slug','name',$valueKey]);
                $slug=$r['slug']??null; $v=$r[$valueKey]??null;
                if (!in_array($slug,$slugs,true)||isset($result[$prefix.$slug])||!is_string($v)||!preg_match($pattern,$v)||!is_string($r['name']??null)) self::fail('Invalid token value.');
                SiteRoutePolicy::text($r['name'],100);
                $result[$prefix.$slug]=$v;
            }
        }
        $result['font-heading']='var(--kern-font-body)';
        return $result;
    }

    private static function choices(mixed $values,array $allow): void
    {
        if (!is_array($values)||!array_is_list($values)||!$values||count($values)>count($allow)) self::fail('Invalid layout choices.');
        $seen=[]; foreach ($values as $v) {if (!in_array($v,$allow,true)||isset($seen[$v])) self::fail('Unknown or duplicate layout choice.'); $seen[$v]=true;}
    }
    public static function id(mixed $id): void { if (!is_string($id)||!preg_match('/\A[a-z][a-z0-9-]{0,63}\z/D',$id)) self::fail('Invalid stable theme entry ID.'); }
    private static function keys(array $a,array $allowed): void {foreach(array_keys($a) as $key) if(!in_array($key,$allowed,true)) self::fail('Unsupported theme property.');}
    private static function filePath(mixed $path): void {
        if (!is_string($path)||!preg_match('~\A(?:theme\.(?:json|css)|(?:templates|parts)/[a-z0-9-]+\.html)\z~D',$path)) self::fail('Unsupported theme asset path.');
    }
    private static function read(string $root,string $relative): string {
        $path=$root.'/'.$relative;
        if (is_link($path)||!is_file($path)||realpath($path)!==$path||filesize($path)>131072) self::fail('Invalid theme source file or symlink.');
        $raw=file_get_contents($path);
        if (!is_string($raw)) self::fail('Cannot read theme source.');
        return $raw;
    }
    private static function decode(string $raw): array {
        try { $v=json_decode($raw,true,32,JSON_THROW_ON_ERROR); $object=json_decode($raw,false,32,JSON_THROW_ON_ERROR); } catch(\JsonException) {self::fail('Malformed theme JSON.');}
        if (!is_array($v)||array_is_list($v)) self::fail('Theme JSON must be an object.');
        preg_match_all('/"(?:[^"\\\\]|\\\\.)*"\s*:/s',$raw,$keys);
        if (count($keys[0])!==self::objectKeys($object)) self::fail('Duplicate or ambiguous JSON keys.');
        return $v;
    }
    private static function objectKeys(mixed $value): int {
        if ($value instanceof \stdClass) {
            $members=get_object_vars($value);
            return count($members)+array_sum(array_map(self::objectKeys(...),$members));
        }
        return is_array($value)?array_sum(array_map(self::objectKeys(...),$value)):0;
    }
    private static function fail(string $message): never {throw new RenderValidationException('invalid_theme',$message);}
}
