<?php

declare(strict_types=1);

namespace App\Domain\Users;

use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

/** Self-service own-account password change, without any identity or role mutation. */
final class OwnAccount
{
    public function profile(int $actorId): array
    {
        $row = DB::table('users')->select('id','name','email','kern_role','kern_layout_edit')->where('id',$actorId)->first();
        abort_if(!$row,401);
        return ['id'=>(int)$row->id,'name'=>(string)$row->name,'email'=>(string)$row->email,
            'role'=>(string)$row->kern_role,'layout_edit'=>(bool)$row->kern_layout_edit];
    }

    public function reserveAttempt(int $actorId): int
    {
        $store = Cache::store('database');
        $limiter = new RateLimiter($store);
        $key = 'kern:profile:password:'.$actorId;
        try {
            return $store->lock($key.':lock',10)->block(2,function () use ($limiter,$key): int {
                if ($limiter->tooManyAttempts($key,5)) return max(1,$limiter->availableIn($key));
                $limiter->hit($key,60);
                return 0;
            });
        } catch (LockTimeoutException) {
            return 2;
        }
    }

    /** Only the installation's own database session table can be atomically revoked with the hash. */
    public function sessionTable(): string
    {
        $connection = config('session.connection') ?? config('database.default');
        $table = config('session.table');
        if (config('session.driver') !== 'database' || $connection !== config('database.default') ||
            config('auth.defaults.guard') !== 'web' || !is_string($table) || !preg_match('/\A[a-zA-Z_][a-zA-Z_0-9]*\z/D',$table)) {
            throw new RuntimeException('Password change unavailable.');
        }
        return $table;
    }

    /** Return a fixed outcome; password and session revocation are in one database transaction. */
    public function changePassword(int $actorId, #[\SensitiveParameter] string $current, #[\SensitiveParameter] string $password): string
    {
        $table = $this->sessionTable();
        return DB::transaction(function () use ($actorId,$current,$password,$table): string {
            $row = DB::table('users')->select('password')->where('id',$actorId)->lockForUpdate()->first();
            if (!$row || !Hash::check($current,(string)$row->password)) return 'incorrect';
            if (Hash::check($password,(string)$row->password)) return 'same';
            DB::table('users')->where('id',$actorId)->update([
                'password'=>Hash::make($password),'remember_token'=>null,'updated_at'=>now(),
            ]);
            DB::table($table)->where('user_id',$actorId)->delete();
            return 'changed';
        });
    }
}
