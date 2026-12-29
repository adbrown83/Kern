<?php

declare(strict_types=1);

namespace App\Domain\Users;

use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Carbon;
use Illuminate\Database\QueryException;
use RuntimeException;
use stdClass;

/** The installation-local, create-only user directory. No credentials in DTOs. */
final class UserDirectory
{
    private const COLUMNS = ['id','name','email','kern_role','kern_layout_edit','created_at'];
    private const ATTEMPTS = 10;
    private const WINDOW_SECONDS = 60;

    public function list(string $q, int $page, int $perPage): array
    {
        $query = DB::table('users');
        if ($q !== '') {
            // Parameter binding alone does not make SQL LIKE wildcards literal.
            $pattern = '%'.strtr($q, ['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
            $query->where(function ($where) use ($pattern): void {
                $where->whereRaw("name ILIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("email ILIKE ? ESCAPE '!'", [$pattern]);
            });
        }
        $total = $query->count();
        $lastPage = max(1, (int)ceil($total / $perPage));
        $page = min($page, $lastPage);
        $rows = $query->select(self::COLUMNS)->orderByRaw('LOWER(name) ASC, LOWER(email) ASC')->orderBy('id')
            ->offset(($page - 1) * $perPage)->limit($perPage)->get();
        return ['items'=>$rows->map(fn(stdClass $row):array=>$this->resource($row))->all(),
            'page'=>$page,'per_page'=>$perPage,'total'=>$total,'last_page'=>$lastPage,'capabilities'=>['can_create'=>true]];
    }

    /** Reserve one creation attempt; database cache persists across workers and requests. */
    public function reserveAttempt(int $actorId): int
    {
        $store = Cache::store('database');
        $limiter = new RateLimiter($store);
        $key = 'kern:users:create:'.$actorId;
        try {
            return $store->lock($key.':lock', 10)->block(2, function () use ($limiter, $key): int {
                if ($limiter->tooManyAttempts($key, self::ATTEMPTS)) {
                    return max(1, $limiter->availableIn($key));
                }
                $limiter->hit($key, self::WINDOW_SECONDS);
                return 0;
            });
        } catch (LockTimeoutException) {
            return 2;
        }
    }

    /** Null is a generic already-used email; caller handles authorization and input shape. */
    public function create(int $actorId, string $name, string $email, string $role, #[\SensitiveParameter] string $password): ?array
    {
        if (!in_array($role, ['viewer','editor','publisher'],true)) {
            throw new RuntimeException('Invalid account role.');
        }
        try {
            return DB::transaction(function () use ($actorId,$name,$email,$role,$password): ?array {
                // Distinct from the route registry's lock. Every UI account creation shares it.
                DB::select('SELECT pg_advisory_xact_lock(527164, 3)');
                $actor = DB::table('users')->select('kern_role')->where('id',$actorId)->sharedLock()->first();
                if (!$actor || $actor->kern_role !== 'publisher') {
                    abort(403);
                }
                // Do not rewrite existing mixed-case accounts; all newly created emails are canonical.
                if (DB::table('users')->whereRaw('LOWER(BTRIM(email)) = ?',[$email])->exists()) {
                    return null;
                }
                $hash = Hash::make($password);
                $now = now();
                $id = DB::table('users')->insertGetId([
                    'name'=>$name,'email'=>$email,'password'=>$hash,'kern_role'=>$role,
                    'kern_layout_edit'=>false,'email_verified_at'=>null,'remember_token'=>null,
                    'created_at'=>$now,'updated_at'=>$now,
                ]);
                $row = DB::table('users')->select(self::COLUMNS)->where('id',$id)->first();
                if (!$row) throw new RuntimeException('Account could not be read.');
                return $this->resource($row);
            });
        } catch (QueryException $e) {
            // Exact database uniqueness is the final defense even for a concurrent direct insert.
            if ((string)$e->getCode()==='23505') return null;
            // Never propagate a SQL exception whose bindings could contain a password hash.
            throw new RuntimeException('Account could not be created.');
        }
    }

    private function resource(stdClass $row): array
    {
        return ['id'=>(int)$row->id,'name'=>(string)$row->name,'email'=>(string)$row->email,
            'role'=>(string)$row->kern_role,'layout_edit'=>(bool)$row->kern_layout_edit,
            'created_at'=>$row->created_at===null?null:Carbon::parse($row->created_at)->toISOString()];
    }
}
